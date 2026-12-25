/**
 * What each side of a dilemma does. The rules keep one effect for all of
 * them, told apart by conditions such as `round == 3 && side == 'A'`; here
 * the blocks behind such a condition are found and written as if every side
 * had an effect of its own.
 */
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import {
  formula,
  type Ast,
} from "../../../../packages/rules/src/mods/formula.ts";

export type Half = "a" | "b";
export type SideOf = { round: number; half: Half };
export const ROUNDS = [1, 3, 5, 7] as const;
export const SIDES: SideOf[] = ROUNDS.flatMap((round) => [
  { round, half: "a" as const },
  { round, half: "b" as const },
]);
export const DILEMMA = "expert.on.dilemma";
export const sideName = ({ round, half }: SideOf) =>
  `第 ${round} 回合 ${half.toUpperCase()} 面`;
export const dilemmaPath = (round: number) =>
  `expert.dilemmas.${(round - 1) / 2}`;

/** Works a formula out as far as round and side settle it. */
function settled(ast: Ast, at: SideOf): unknown {
  switch (ast[0]) {
    case "lit":
      return ast[1];
    case "id":
      return ast[1] === "round"
        ? at.round
        : ast[1] === "side"
          ? at.half.toUpperCase()
          : undefined;
    case "un": {
      const v = settled(ast[2], at);
      return ast[1] === "!" && v !== undefined ? !v : undefined;
    }
    case "bin": {
      const [l, r] = [settled(ast[2], at), settled(ast[3], at)];
      const known = (v: unknown) => v !== undefined;
      if (ast[1] === "&&") {
        if ((known(l) && !l) || (known(r) && !r)) return false;
        return known(l) && known(r) ? true : undefined;
      }
      if (ast[1] === "||") {
        if ((known(l) && l) || (known(r) && r)) return true;
        return known(l) && known(r) ? false : undefined;
      }
      if (!known(l) || !known(r)) return undefined;
      const [a, b] = [l as number, r as number];
      switch (ast[1]) {
        case "==":
          return a === b;
        case "!=":
          return a !== b;
        case ">":
          return a > b;
        case ">=":
          return a >= b;
        case "<":
          return a < b;
        case "<=":
          return a <= b;
      }
      return undefined;
    }
    default:
      return undefined;
  }
}
/** Yes, no, or `undefined` where the table has a say as well. */
export function happens(when: unknown, at: SideOf): boolean | undefined {
  if (when === undefined || when === "") return true;
  if (typeof when === "boolean") return when;
  try {
    const v = settled(formula(String(when)), at);
    return v === undefined ? undefined : !!v;
  } catch {
    return undefined;
  }
}
const conditionOf = ({ round, half }: SideOf) =>
  `round == ${round} && side == '${half.toUpperCase()}'`;
const listOf = (def: ModuleDef) =>
  (def.expert?.on?.dilemma ?? []) as (Block | undefined)[];
/** Whether a block does nothing but hold the effect of one side. */
const isFor = (b: Block | undefined, at: SideOf) =>
  b?.do === "if" &&
  !b.off &&
  b.when === undefined &&
  !(b.else as unknown[] | undefined)?.length &&
  SIDES.every(
    (s) => happens(b.if, s) === (s.round === at.round && s.half === at.half),
  );

/** Where the blocks of one side stand, or would stand. */
export function sidePath(def: ModuleDef, at: SideOf): string {
  const list = listOf(def);
  const i = list.findIndex((b) => isFor(b, at));
  return `${DILEMMA}.${i < 0 ? list.length : i}.then`;
}
export const sideBlocks = (def: ModuleDef, at: SideOf): Block[] => {
  const b = listOf(def).find((v) => isFor(v, at));
  return Array.isArray(b?.then) ? (b.then as Block[]) : [];
};
/** The side a place in the common effect belongs to. */
export const sideAt = (def: ModuleDef, path: string): SideOf | undefined =>
  path.startsWith(`${DILEMMA}.`)
    ? SIDES.find((s) => {
        const home = sidePath(def, s);
        return (
          home.startsWith(`${path}.`) ||
          path === home ||
          path.startsWith(`${home}.`)
        );
      })
    : undefined;
/**
 * What needs no asking at a place, as formulas and names: the blocks of a
 * side only run in its round, once it was chosen, and later rounds have
 * nothing to tell yet.
 */
export function settledAt(def: ModuleDef, path: string): Set<string> {
  const found = new Set<string>();
  const known = (round: number) =>
    ["A", "B"].forEach((v) => found.add(`side(${round}) == '${v}'`));
  const side = sideAt(def, path);
  if (side && path.startsWith(`${sidePath(def, side)}.`)) {
    ["round", "side", "side == 'A'", "side == 'B'"].forEach((v) =>
      found.add(v),
    );
    ROUNDS.filter((r) => r >= side.round).forEach(known);
  }
  // A lasting skill hangs on a moment behind `side(5) == 'A'`.
  const hook = /^(expert\.on\.[\w-]+\.\d+)\.then/.exec(path);
  if (hook) {
    const [on, key, i] = hook[1].split(".").slice(1);
    const test = String((def.expert as any)?.[on]?.[key]?.[i]?.if ?? "");
    const m = /^side\((\d)\) == '[AB]'(?: && |$)/.exec(test);
    if (m) known(Number(m[1]));
  }
  const action = /^expert\.actions\.(\d+)(?:\.|$)/.exec(path);
  const from = action && def.expert?.actions?.[Number(action[1])];
  if (from && from.uses && from.side) known(from.uses);
  return found;
}
/**
 * After a change to the blocks of one side: puts the condition around the
 * first of them, and takes it away with the last.
 */
export function settleSide(
  def: ModuleDef,
  at: SideOf,
  path: string,
): ModuleDef {
  const index = Number(path.split(".")[3]);
  const list = [...listOf(def)];
  const now = list[index];
  if (!now) return def;
  if ((now.then as unknown[] | undefined)?.length) {
    if (now.do) return def;
    list[index] = { do: "if", if: conditionOf(at), then: now.then };
  } else list.splice(index, 1);
  const { dilemma: _, ...on } = def.expert!.on ?? {};
  return {
    ...def,
    expert: {
      ...def.expert!,
      on: list.length ? { ...on, dilemma: list as Block[] } : on,
    },
  };
}
/** Blocks written for several sides at once, or for more than the side. */
export const sharedBlocks = (def: ModuleDef) =>
  listOf(def).flatMap((block, i) =>
    block && !SIDES.some((s) => isFor(block, s))
      ? [{ block, path: `${DILEMMA}.${i}` }]
      : [],
  );
/** Those of them one side does too; not `sure` where it depends. */
export const alsoHere = (def: ModuleDef, at: SideOf) =>
  sharedBlocks(def).flatMap(({ block, path }) => {
    if (block.off) return [];
    const when = happens(block.when, at);
    const inner =
      block.do === "if" && !(block.else as unknown[] | undefined)?.length
        ? happens(block.if, at)
        : true;
    if (when === false || inner === false) return [];
    return [{ block, path, sure: when === true && inner === true }];
  });
