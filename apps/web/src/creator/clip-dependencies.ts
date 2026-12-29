import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import {
  formula,
  template,
  walk,
  type Ast,
} from "../../../../packages/rules/src/mods/formula.ts";
import { print } from "../../../../packages/rules/src/mods/words.ts";
import { sharedSpec } from "../../../../packages/rules/src/mods/variables.ts";
import { LIMITS } from "../../../../packages/rules/src/mods/pack.ts";
import type { BlockClip } from "./clip.ts";
import { fields, type Namespace } from "./source-fields.ts";

const names = ["zones", "formulas", "pieces", "parts"] as const;
type Moves = Record<Namespace, Map<string, string>>;
const unsafe =
  "同名内容用了动态引用或未完成的式子，不能安全改名。请先改名或修正式子，再粘贴。原稿未改动。";

/** Copy only playable content and local annotations, not an editable instance's identity. */
export function detached<T>(source: T): T {
  const result = structuredClone(source);
  function strip(x: any) {
    if (!x || typeof x !== "object") return;
    if (typeof x.do === "string") delete x.bookRef;
    for (const value of Object.values(x)) strip(value);
  }
  strip(result);
  return result;
}

function render(
  value: string,
  text: boolean,
  moves: Moves,
  local: Set<string>,
  formulas: Record<string, string>,
) {
  if (!moves.zones.size && !moves.pieces.size && !moves.formulas.size) return;
  // The parser caches its trees. Never edit one that belongs to a running game.
  const ast = structuredClone(text ? template(value) : [formula(value)]);
  let dirty = false;
  for (const item of ast) {
    if (typeof item === "string") continue;
    walk(item, (node, bound) => {
      if (node[0] !== "call" && node[0] !== "id") return;
      const name = node[1];
      if (node[0] === "id" && bound.includes(name)) return;
      const next = moves.formulas.get(name);
      if (next) {
        if (
          node[0] === "id" &&
          (local.has(name) || local.has(next) || bound.includes(next))
        )
          throw Error(unsafe);
        node[1] = next;
        dirty = true;
        return;
      }
      if (node[0] !== "call" || Object.hasOwn(formulas, name)) return;
      const map =
        name === "note"
          ? moves.zones
          : name === "pieces" || name === "piecesLeft"
            ? moves.pieces
            : undefined;
      if (!map?.size) return;
      const literal = node[2][0];
      if (literal?.[0] !== "lit" || typeof literal[1] !== "string")
        throw Error(unsafe);
      const to = map.get(literal[1]);
      if (to) {
        literal[1] = to;
        dirty = true;
      }
    });
  }
  if (!dirty) return;
  const next = ast
    .map((node: Ast | string) =>
      typeof node === "string"
        ? node
        : text
          ? "{" + print(node) + "}"
          : print(node),
    )
    .join("");
  const roundTrip = text ? template(next) : [formula(next)];
  if (JSON.stringify(ast) !== JSON.stringify(roundTrip)) throw Error(unsafe);
  return next;
}

function move(raw: BlockClip, moves: Moves) {
  const copy = structuredClone(raw);
  const local = new Set<string>();
  const source = {
    blocks: copy.blocks,
    parts: copy.parts,
    components: copy.components,
    pieces: copy.pieces,
    formulas: copy.formulas,
  };
  fields(source, "", {
    ref() {},
    expression() {},
    inactive: true,
    block(b) {
      if (b.do === "set") local.add(b.name);
      if (b.as) local.add(b.as);
      if (b.do === "auction") {
        local.add(b.winner || "winner");
        local.add(b.price || "price");
      }
    },
  });
  fields(source, "", {
    modify: true,
    inactive: true,
    ref() {},
    replace: (kind, name) => moves[kind].get(name) ?? name,
    expression(value, _path, text) {
      return render(value, text, moves, local, raw.formulas ?? {});
    },
  });
  for (const kind of names)
    for (const [id, next] of moves[kind]) {
      const table = copy[kind] as Record<string, unknown>;
      if (kind === "parts" && copy.components?.[id]) {
        copy.components[next] = copy.components[id];
        delete copy.components[id];
      }
      table[next] = table[id];
      delete table[id];
    }
  return copy;
}

/** Renaming a leaf may make previously identical callers differ. Resolve those
 * up the chain before the editor inserts any block or adds any asset. */
export function resolveClip(
  def: ModuleDef,
  raw: BlockClip,
): { clip: BlockClip; problem: string } {
  const moves: Moves = {
    zones: new Map(),
    formulas: new Map(),
    pieces: new Map(),
    parts: new Map(),
  };
  let clip = raw;
  try {
    for (let pass = 0; pass <= 64; pass++) {
      let changed = false;
      for (const kind of names) {
        const mine = def[kind] ?? {};
        const occupied = new Set([
          ...Object.keys(mine),
          ...Object.keys(raw[kind] ?? {}),
          ...moves[kind].values(),
        ]);
        for (const [id, source] of Object.entries(clip[kind] ?? {})) {
          if (!Object.hasOwn(mine, id)) continue;
          const target = (mine as Record<string, unknown>)[id];
          if (JSON.stringify(source) === JSON.stringify(target) &&
              (kind !== "parts" || JSON.stringify(clip.components?.[id]) === JSON.stringify(def.components?.[id])))
            continue;
          if (kind === "zones") {
            const zone = def.zones?.[id],
              brought = clip.zones?.[id];
            if (
              zone?.variable?.shared &&
              brought?.variable?.shared &&
              sharedSpec(zone) === sharedSpec(brought)
            )
              continue;
          }
          const limit = kind === "pieces" ? 32 : 24;
          let next = id;
          for (let n = 2; occupied.has(next); n++)
            next =
              id.slice(0, limit - 1 - String(n).length) +
              (kind === "formulas" ? "_" : "-") +
              n;
          occupied.add(next);
          moves[kind].set(id, next);
          changed = true;
        }
      }
      if (!changed) {
        if (
          new Set([
            ...Object.keys(def.pieces ?? {}),
            ...Object.keys(clip.pieces ?? {}),
          ]).size > LIMITS.pieces
        )
          return {
            clip: raw,
            problem:
              "粘贴后特殊影响力会超过 " +
              LIMITS.pieces +
              " 种。请先整理，原稿未改动。",
          };
        return { clip, problem: "" };
      }
      clip = move(raw, moves);
    }
  } catch {
    return { clip: raw, problem: unsafe };
  }
  return { clip: raw, problem: "引用层级过深，无法安全合并。请先拆分技能。" };
}
