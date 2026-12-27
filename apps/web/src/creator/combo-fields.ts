import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import {
  BLOCKS,
  type Block,
} from "../../../../packages/rules/src/mods/blocks.ts";
import { checkDraft } from "../../../../packages/rules/src/mods/draft.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { placeBlocks, type BlockClip } from "./clip.ts";
import { at, put } from "./model.ts";
export type ComboField = {
  path: string;
  label: string;
  value: number;
  resource?: boolean;
};
/** Only literal amounts. Formulas, names and display text retain their meaning. */
export function comboFields(clip: BlockClip) {
  const fields: ComboField[] = [];
  const visit = (group: Block[], path: string) => {
    if (!Array.isArray(group)) return;
    group.forEach((block, i) => {
      if (!block || block.off || !Object.hasOwn(BLOCKS, block.do)) return;
      const type = BLOCKS[block.do];
      for (const [name, field] of Object.entries(type.fields)) {
        const value = block[name];
        const here = [path, i, name].join(".");
        const label = type.label + " · " + field.label;
        if (field.type === "num" && typeof value === "number")
          fields.push({ path: here, label, value });
        if (field.type === "res" && value && typeof value === "object") {
          for (const key of RESOURCES)
            if (typeof value[key] === "number")
              fields.push({
                path: here + "." + key,
                label: label + " " + RESOURCE_NAMES[key],
                value: value[key],
                resource: true,
              });
        }
        if (field.type === "blocks") visit(value, here);
        if (field.type === "choices" && Array.isArray(value))
          value.forEach((opt, j) => visit(opt?.then, here + "." + j + ".then"));
      }
    });
  };
  visit(clip.blocks, "blocks");
  return fields;
}
export function changeField(clip: BlockClip, field: ComboField, value: number) {
  if (!comboFields(clip).some((f) => f.path === field.path))
    throw Error("原积木已经变化");
  return put(clip, field.path, value);
}
/** Only problems added by this insertion should block it. */
export function comboProblem(
  pack: CardPack,
  def: ModuleDef,
  path: string,
  clip: BlockClip,
) {
  try {
    const placed = placeBlocks(pack, def, clip);
    if (placed.problem) return placed.problem;
    const prev = at(def, path);
    const target = put(placed.def, path, [
      ...(Array.isArray(prev) ? prev : []),
      ...placed.blocks,
    ]);
    const before = new Set(checkDraft(pack).map((v) => v.at + " " + v.text));
    const current = {
      ...placed.pack,
      cards: placed.pack.cards.map((v) => (v === def ? target : v)),
    };
    return checkDraft(current).find((v) => !before.has(v.at + " " + v.text))
      ?.text;
  } catch {
    return "请检查组合中的依赖和资源。";
  }
}
