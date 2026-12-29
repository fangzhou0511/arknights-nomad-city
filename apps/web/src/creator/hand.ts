/** The cards one entry consists of, and which of them a tab is about. */
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import { ROUNDS, sideAt, SIDES, type SideOf } from "./dilemma.ts";
import { slotAt } from "./model.ts";
import { RULES } from "./standing.ts";
import { sideOfSkill, sideTab, skillsOf } from "./skills.ts";

export const NOTES = "notes";
export { sideTab };
export const sideOfTab = (def: ModuleDef | undefined, tab: string) =>
  def?.expert ? SIDES.find((s) => sideTab(s) === tab) : undefined;
export const dilemmaCard = (round: number) => `dilemma.${round}`;
export type Held = { id: string; label: string };
/**
 * Every card of the entry. The first is its board, where the rest of the
 * settings are. A scenario is no card, so it has none.
 */
export function cardsOf(def: ModuleDef): Held[] {
  if (def.scenario) return [];
  const many = (key: "roles" | "facilities" | "patterns"): Held[] => {
    const all = def[key] ?? [];
    return all.map((v, i) => ({
      id: `${key}.${i}`,
      // One facility often comes in several colours under the same name.
      label:
        "color" in v && all.filter((x) => x.name === v.name).length > 1
          ? `${v.name} · ${{ red: "红", yellow: "黄", blue: "蓝", wild: "彩色" }[v.color]}`
          : v.name,
    }));
  };
  return [
    ...(def.expert
      ? [
          { id: "expert", label: "企业家牌" },
          ...ROUNDS.map((r) => ({
            id: dilemmaCard(r),
            label: `第 ${r} 回合抉择`,
          })),
        ]
      : []),
    ...(def.company ? [{ id: "company", label: "企业板" }] : []),
    ...many("roles"),
    ...many("facilities"),
    ...many("patterns"),
  ];
}
/** The card a tab or a place inside the entry belongs to. */
export function cardAt(def: ModuleDef, tab: string): string {
  const cards = cardsOf(def);
  const main = cards[0]?.id ?? "";
  if (tab === NOTES || tab.startsWith("parts.")) return NOTES;
  const side = sideOfSkill(def, tab);
  if (side) return dilemmaCard(side.round);
  const path = tab.replace(/^card\./, "");
  return (
    cards.find((c) => path === c.id || path.startsWith(`${c.id}.`))?.id ?? main
  );
}
/** The tab in which something inside the entry is set. */
export function tabAt(def: ModuleDef, path: string): string {
  const side = sideAt(def, path);
  if (side) return sideTab(side);
  const written = /^expert\.dilemmas\.(\d)(?:\.(\w+))?/.exec(path);
  if (written)
    return sideTab({
      round: ROUNDS[Number(written[1])],
      half: ["b", "back"].includes(written[2]) ? "b" : "a",
    });
  // Inside a skill, or one of its settings beside the blocks.
  for (const s of def.expert ? [...SIDES, undefined] : [])
    for (const { tab, type } of skillsOf(def, s))
      if (
        type !== "now" &&
        `${path}.`.startsWith(`${tab.replace(/\.(do|then)$/, "")}.`)
      )
        return tab;
  // Bent rules are skills too, of the first side that has them.
  const rule = RULES.find((r) => path === `expert.${r.key}`);
  if (rule) return `rule.${rule.key}.0`;
  const slot = slotAt(def, path);
  if (slot) return slot.path;
  if (path.startsWith("scenario.maps"))
    return `map${path.slice("scenario.maps".length)}`;
  if (
    /^(zones|formulas|parts|commands|entities|overrides|strategy|statuses|reactions|decks|panel|economy|listen|signals|triggers|components)(\.|$)/.test(
      path,
    )
  )
    return NOTES;
  const action = /^expert\.actions\.\d+/.exec(path);
  if (action) return `${action[0]}.do`;
  const card = /^(roles|facilities|patterns)\.\d+/.exec(path);
  return card && cardsOf(def).length > 1 ? `card.${card[0]}` : "face";
}
