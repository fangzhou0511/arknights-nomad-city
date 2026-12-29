import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { put } from "./model.ts";
/** Only replace known image slots. Literal labels, formulas, sounds and unknown
 * extension data must not be rewritten if they happen to use the same word. */
const slots = new Set([
  "image",
  "avatar",
  "art",
  "bust",
  "back",
  "cover",
  "portrait",
  "backdrop",
  "scene",
]);
export function assetUses(pack: CardPack) {
  const used = new Map<string, string[]>();
  function visit(value: unknown, path: string, depth: number) {
    if (depth > 70 || !value || typeof value !== "object") return;
    for (const [key, item] of Object.entries(value)) {
      const at = path + "." + key;
      if (
        typeof item === "string" &&
        item &&
        !item.startsWith("/") &&
        (slots.has(key) || (key === "icon" && /(^|\.)design$/.test(path)))
      ) {
        if (key === "scene" && /^(desk|dossier|view-\w+)$/.test(item)) continue;
        if (key === "image" && /\.options\.\d+$/.test(path)) continue;
        if (!used.has(item)) used.set(item, []);
        used.get(item)!.push(at);
      } else if (key !== "zones" && key !== "formulas")
        visit(item, at, depth + 1);
    }
  }
  visit(pack.design, "design", 0);
  visit(pack.cards, "cards", 0);
  visit(pack.campaign, "campaign", 0);
  return used;
}
export function collectMedia(pack: CardPack, uses: Map<string, string[]>) {
  const first = new Map<string, string>();
  const duplicates = new Map<string, string>();
  for (const [id, data] of Object.entries(pack.images)) {
    if (first.has(data)) duplicates.set(id, first.get(data)!);
    else first.set(data, id);
  }
  let next = pack;
  const images = { ...pack.images };
  for (const [id, into] of duplicates) {
    for (const path of uses.get(id) ?? []) next = put(next, path, into);
  }
  // Keep a copy if even one reference remains, including draft-only assets.
  const text = JSON.stringify({
    ...next,
    images: undefined,
    sounds: undefined,
  });
  let freed = 0;
  for (const id of duplicates.keys()) {
    if (text.includes(JSON.stringify(id))) continue;
    delete images[id];
    freed++;
  }
  return { pack: { ...next, images }, duplicates, freed };
}
export function imageKey(images: Record<string, string>, data: string) {
  const existing = Object.keys(images).find(
    (k) => images[k] === data && !k.startsWith("auto-"),
  );
  if (existing) return existing;
  let n = 1;
  while (Object.hasOwn(images, "design-" + n)) n++;
  return "design-" + n;
}
