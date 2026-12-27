import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";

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
  def.panel?.items?.forEach((item, i) => {
    if (item.source === "zone:" + id) paths.add("panel.items." + i + ".source");
  });
  return [...paths];
}
