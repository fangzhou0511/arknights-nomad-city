import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import type { BlockClip } from "./clip.ts";

const reads = /\bnote\s*\(\s*(['"])([^'"]+)\1/g;
const writes = (v: any) => v.do === "variable" || v.do === "note";
export function references(def: ModuleDef, id: string) {
  const paths = new Set<string>();
  function visit(v: unknown, at: string) {
    if (typeof v === "string") {
      for (const m of v.matchAll(reads)) if (m[2] === id) paths.add(at);
    } else if (v && typeof v === "object") {
      if (writes(v) && "name" in v && v.name === id) paths.add(at);
      for (const [k, child] of Object.entries(v))
        if (at || k !== "zones") visit(child, at ? at + "." + k : k);
    }
  }
  visit(def, "");
  return [...paths];
}

/** Bring a conflicting definition along with its own id. No silent rebinding. */
export function resolveVariables(def: ModuleDef, clip: BlockClip): BlockClip {
  const assigned = new Set([
    ...Object.keys(def.zones ?? {}),
    ...Object.keys(clip.zones ?? {}),
  ]);
  const names = new Map<string, string>();
  for (const [id, z] of Object.entries(clip.zones ?? {})) {
    const existing = def.zones?.[id];
    if (
      !existing ||
      (!existing.variable && !z.variable) ||
      JSON.stringify(z) === JSON.stringify(existing)
    )
      continue;
    let next = id;
    for (let i = 2; assigned.has(next); i++)
      next = id.slice(0, 23 - String(i).length) + "-" + i;
    assigned.add(next);
    names.set(id, next);
  }
  if (!names.size) return clip;
  const copy = structuredClone(clip);
  for (const [id, next] of names) {
    copy.zones![next] = copy.zones![id];
    delete copy.zones![id];
  }
  function visit(v: any) {
    if (!v || typeof v !== "object") return;
    if (writes(v) && names.has(v.name)) v.name = names.get(v.name);
    for (const [key, child] of Object.entries(v)) {
      if (typeof child === "string")
        v[key] = child.replace(reads, (m, q, id) =>
          names.has(id) ? m.slice(0, -id.length - 1) + names.get(id) + q : m,
        );
      else visit(child);
    }
  }
  visit(copy.blocks);
  visit(copy.parts);
  visit(copy.formulas);
  visit(copy.pieces);
  return copy;
}
