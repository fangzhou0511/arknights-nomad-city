/** The official cards and maps to start from, as the creator offers them. */
import type {
  FaceStyle,
  FacilityDef,
  ModuleDef,
  RoleDef,
} from "../../../../packages/rules/src/mods/compile.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import {
  ENTREPRENEURS,
  oripathyArt,
} from "../../../../packages/rules/src/oripathy-data.ts";
import {
  allTemplates,
  cardTemplates,
  type CardTemplate,
} from "../../../../packages/shared/card-templates.ts";
import { officialMap } from "../board-layout.ts";
import { sideName, SIDES, type SideOf } from "./dilemma.ts";
import { sideOf, type Side } from "./face/card.ts";
import { plainMap } from "./map-edit.ts";
import { adopt, at, newCard, newOwnFacility, newRole } from "./model.ts";

export const templatesOf = (kind: ModuleDef["kind"]): CardTemplate[] =>
  kind === "scenario" ? [] : cardTemplates()[kind];
/** The board, role or other thing that carries the card's name. */
const mainOf = (def: ModuleDef) =>
  def.expert ??
  def.company ??
  def.roles?.[0] ??
  def.facilities?.[0] ??
  def.patterns?.[0];
const isFresh = (def: ModuleDef) =>
  /^新(角色|设施|样式|企业|企业家)$/.test(def.name);
const text = (def: ModuleDef) =>
  JSON.stringify(def).replaceAll(`"id":"${def.id}"`, '"id":""');

/** The card with the effects and looks of an official one, all to change. */
export function fromTemplate(
  pack: CardPack,
  def: ModuleDef,
  id: string,
): ModuleDef {
  const { card } = templatesOf(def.kind).find((v) => v.id === id)!;
  const own = structuredClone(card);
  own.id = def.id;
  mainOf(own)!.id = mainOf(def)?.id ?? def.id;
  const others = { ...pack, cards: pack.cards.filter((c) => c.id !== def.id) };
  const next = adopt(others, own);
  if (def.replaces) next.replaces = def.replaces;
  // A name the author has thought of stays.
  if (!isFresh(def) && !usedTemplate(def))
    next.name = mainOf(next)!.name = def.name;
  return next;
}
/** One without a picture of its own is told by its plain figure and line. */
const look = (face?: FaceStyle) =>
  face?.art ?? (face?.figure && face.sub && `${face.figure} ${face.sub}`);
/** The template a card has been made from, as long as its looks tell. */
export function usedTemplate(def: ModuleDef): CardTemplate | undefined {
  const main = mainOf(def);
  const mine = look(main?.face);
  return templatesOf(def.kind).find((t) =>
    t.kind === "pattern"
      ? t.name === main?.name && !main.image
      : !!mine && mine === look(mainOf(t.card)!.face),
  );
}
/** Whether taking a template would lose something the author has made. */
export function wouldLose(pack: CardPack, def: ModuleDef): boolean {
  const from = usedTemplate(def);
  const plain = from
    ? fromTemplate(pack, def, from.id)
    : { ...newCard({ ...pack, cards: [] }, def.kind) };
  if (!from) {
    // As it came, whatever number it was given.
    plain.id = def.id;
    mainOf(plain)!.id = mainOf(def)?.id ?? def.id;
    if (def.replaces) plain.replaces = def.replaces;
  }
  return text(plain) !== text(def);
}
/** A card that comes with another, such as `roles.0` of an entrepreneur. */
type Part = RoleDef | FacilityDef;
const partKind = (path: string) =>
  path.startsWith("roles.") ? ("role" as const) : ("facility" as const);
function usedPart(path: string, part: Part) {
  const mine = look(part.face);
  return templatesOf(partKind(path)).find(
    (t) => mine && mine === look(mainOf(t.card)!.face),
  );
}
/** The template the card, or one that comes with it, was made from. */
export const usedAt = (def: ModuleDef, path?: string) =>
  path ? usedPart(path, at(def, path)) : usedTemplate(def);
const freshPart = (part: Part) => /^专属(角色 \d+|设施)$/.test(part.name);
const speaksOf = (v: unknown, id: string) =>
  JSON.stringify(v ?? "").includes(`card('${id}')`);

/** The card with one that comes with it made like an official one. */
export function partFromTemplate(
  pack: CardPack,
  def: ModuleDef,
  path: string,
  id: string,
): ModuleDef {
  const [list, spot] = path.split(".") as ["roles" | "facilities", string];
  const n = Number(spot);
  const mine = at(def, path) as Part;
  const { card } = templatesOf(partKind(path)).find((v) => v.id === id)!;
  // Cards the former template dealt out go with it, unless still in use.
  const dealt = (def.roles ?? []).filter(
    (r, i) => r.extra && r.id !== mine.id && i > n && speaksOf(mine, r.id),
  );
  const rest = {
    ...def,
    [list]: def[list]!.map((v) => (v === mine ? { id: v.id } : v)),
    ...(list === "roles" ? {} : { roles: def.roles }),
  };
  const left = {
    ...rest,
    roles: rest.roles?.filter((r) => !dealt.some((v) => v.id === r.id)),
  };
  const gone =
    list === "roles" ? dealt.filter((r) => !speaksOf(left, r.id)) : [];
  const base = {
    ...def,
    [list]: def[list]!.filter((v) => !gone.some((r) => r.id === v.id)),
  };
  const others = {
    ...pack,
    cards: pack.cards.map((c) => (c.id === def.id ? base : c)),
  };
  const made = adopt(others, structuredClone({ ...card, id: "part" }));
  const [main, ...more] = made[list] as Part[];
  const own: Part = {
    ...(JSON.parse(
      JSON.stringify(main).replaceAll(
        `card('${main.id}')`,
        `card('${mine.id}')`,
      ),
    ) as Part),
    id: mine.id,
  };
  // A name the author has thought of stays, and so does how it is dealt.
  if (!freshPart(mine) && mine.name !== usedPart(path, mine)?.name)
    own.name = mine.name;
  if ("copies" in mine && "copies" in own) {
    own.copies = mine.copies;
    if (mine.special) own.special = true;
  }
  if ("extra" in mine && mine.extra) (own as RoleDef).extra = true;
  return {
    ...base,
    [list]: [...base[list]!.map((v) => (v.id === mine.id ? own : v)), ...more],
  };
}
/** Whether a template in its place would lose something the author has made. */
export function partWouldLose(
  pack: CardPack,
  def: ModuleDef,
  path: string,
): boolean {
  const mine = at(def, path) as Part;
  const from = usedPart(path, mine);
  const plain: Part = from
    ? at(partFromTemplate(pack, def, path, from.id), path)
    : partKind(path) === "role"
      ? newRole(mine.id)
      : { ...newOwnFacility(), id: mine.id };
  // Names stay, and cards dealt along may have got other numbers.
  const bare = (v: Part) =>
    JSON.stringify({ ...v, name: "" }).replace(/card\('[^']*'\)/g, "");
  return bare(plain) !== bare(mine);
}
/** The printed official card a side was modelled on. */
export function printedLike(def: ModuleDef, side: Side): string | undefined {
  const used = usedTemplate(def);
  if (def.kind !== "entrepreneur") {
    const [, list, n] =
      /^(roles|facilities|patterns)\.(\d+)$/.exec(side.path) ?? [];
    if (!list || n === "0" || side.path === "company") return used?.printed;
    // The other cards that came with it have the picture as their art.
    const art = def[list as "roles"]?.[Number(n)]?.face?.art;
    return allTemplates().some((t) =>
      t.card[list as "roles"]?.some((v) => art && v.face?.art === art),
    )
      ? art
      : undefined;
  }
  const who = used?.id ?? def.replaces;
  if (!ENTREPRENEURS.some((e) => e.id === who)) return undefined;
  return scanOf(who!, sideOf(side.path, side.half));
}
/** The scan of an entrepreneur's board or of one side of a dilemma. */
function scanOf(id: string, side?: SideOf) {
  const who = ENTREPRENEURS.find((e) => e.id === id)!;
  return side
    ? oripathyArt(who.dilemmas[(side.round - 1) / 2]).replace(
        /\.webp$/,
        side.half === "b" ? "-back.webp" : ".webp",
      )
    : oripathyArt(who.face);
}
export const printedSide = (t: CardTemplate, side?: SideOf) =>
  side ? scanOf(t.id, side) : t.printed;
/** Every official card a face can be held against. */
export function officialFaces(
  kind: Side["kind"],
): { group: string; list: { name: string; src: string }[] }[] {
  if (kind === "event" || kind === "award") return [];
  if (kind === "dilemma")
    return templatesOf("entrepreneur").map((t) => ({
      group: t.name,
      list: SIDES.map((s) => ({ name: sideName(s), src: scanOf(t.id, s) })),
    }));
  const list = templatesOf(kind === "expert" ? "entrepreneur" : kind);
  return [
    {
      group: "官方牌",
      list: list.map((t) => ({ name: t.name, src: t.printed })),
    },
  ];
}

/** Scenarios that change nothing yet but have the printed boards to change. */
export const MAP_EXAMPLES: ModuleDef[] = [
  {
    id: "official-map",
    kind: "scenario",
    name: "官方原版地图",
    note: "官方图一点没动，在上面加资源点和航道。",
    scenario: { rules: {}, maps: [officialMap(3), officialMap(4)] },
  },
  {
    id: "official-map-free",
    kind: "scenario",
    name: "官方地图 · 全部可改",
    note: "位置和官方一样，每一处都能拖动、删除。",
    scenario: {
      rules: {},
      maps: [plainMap(officialMap(3)), plainMap(officialMap(4))],
    },
  },
];
