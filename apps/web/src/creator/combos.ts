/**
 * What stands ready under 「常用组合」 in the window that adds blocks, and what
 * is put away under 「更多组合」. Which is where, and in which order, is the
 * author's own setting: it holds for every draft and outlasts a visit.
 */
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import { clipboard, favourites, type Favourite } from "./clip.ts";
import { box } from "./creator-store.ts";
import { forRoles, RECIPES } from "./model.ts";
import { PINS, ROLE_PINS, type PinKind } from "./pins.ts";
import { validPreset } from "./mechanisms.ts";
import { sayBlock } from "./words.ts";

export type Zone = "main" | "more";
export type Combo = {
  id: string;
  label: string;
  hint: string;
  /** One of these three is what it adds. */
  blocks?: Block[];
  pin?: PinKind;
  own?: Favourite;
};
type Built = Combo & { zone: Zone; role?: boolean };

/** The rules an author asks for most often; the others are put away. */
const READY = [
  "swap",
  "cut",
  "score",
  "extra.scoreChange",
  "extra.convert",
  "extra.stack",
  "role.paysBasics",
];
const BUILT: Built[] = [
  ...RECIPES.map(({ id, label, hint, blocks, role, rare }): Built => ({
    id: `recipe.${id}`,
    label,
    hint,
    blocks,
    zone: rare ? "more" : "main",
    ...(role ? { role } : {}),
  })),
  ...[...PINS, ...ROLE_PINS]
    .filter((v) => !v.old)
    .map((pin): Built => ({
      id: `pin.${pin.id}`,
      label: pin.label,
      hint: pin.hint,
      pin,
      zone: READY.includes(pin.id) ? "main" : "more",
    })),
];

/** Only what the author has moved; everything else is where it began. */
export type Layout = {
  main: string[];
  more: string[];
  /** The order of the plain blocks, by their group. */
  blocks: Record<string, string[]>;
};
const PLAIN: Layout = { main: [], more: [], blocks: {} };
let layout = PLAIN;
const tell = (next: Layout) => {
  layout = next;
  clipboard.tell();
};
export const combos = {
  get: () => layout,
  watch: clipboard.watch,
  async load() {
    const kept = await box.get<Partial<Layout>>("kept", "combos");
    if (kept) tell({ ...PLAIN, ...kept });
  },
  async set(next: Layout) {
    tell(next);
    await box.put("kept", "combos", next);
  },
  reset: () => combos.set(PLAIN),
  /** Puts what the author has built away under a name of its own. */
  async keep(name: string, clip: Favourite["clip"]) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const fresh = await favourites.add([{ id, name, clip }]);
    if (fresh)
      await combos.set(
        moved(
          layout,
          favourites.get(),
          `own.${id}`,
          "more",
          zones(layout, favourites.get()).more[0],
        ),
      );
    return fresh > 0;
  },
};

/** Everything there is, each in its zone and in its order. */
export function zones(
  { main, more }: Layout,
  own: readonly Favourite[],
): Record<Zone, string[]> {
  const all = [
    ...own.map((v): [string, Zone] => [`own.${v.id}`, "main"]),
    ...BUILT.map((v): [string, Zone] => [v.id, v.zone]),
  ];
  const known = new Set(all.map(([id]) => id));
  const placed = new Set([...main, ...more]);
  const rest = (zone: Zone) =>
    all.flatMap(([id, z]) => (z === zone && !placed.has(id) ? [id] : []));
  return {
    main: [...main.filter((id) => known.has(id)), ...rest("main")],
    more: [...more.filter((id) => known.has(id)), ...rest("more")],
  };
}
/** Takes the place of another one, as in a hand of cards. */
export function reordered(
  list: readonly string[],
  id: string,
  onto?: string,
): string[] {
  const from = list.indexOf(id);
  const to = onto === undefined ? -1 : list.indexOf(onto);
  if (id === onto) return [...list];
  const left = list.filter((v) => v !== id);
  if (to < 0) return [...left, id];
  // Within a list it lands where the other one stood.
  left.splice(from >= 0 && from < to ? to : left.indexOf(onto!), 0, id);
  return left;
}
export function moved(
  now: Layout,
  own: readonly Favourite[],
  id: string,
  zone: Zone,
  onto?: string,
): Layout {
  const { main, more } = zones(now, own);
  const lists = {
    main: main.filter((v) => zone === "main" || v !== id),
    more: more.filter((v) => zone === "more" || v !== id),
  };
  return { ...now, ...lists, [zone]: reordered(lists[zone], id, onto) };
}
/** Blocks of a group as the author has laid them out. */
export const inOrder = <T>(
  items: readonly T[],
  idOf: (v: T) => string,
  order: readonly string[] = [],
) => {
  const place = (v: T) => {
    const i = order.indexOf(idOf(v));
    return i < 0 ? order.length : i;
  };
  return [...items].sort((a, b) => place(a) - place(b));
};

const speaks = (v: unknown): boolean =>
  Array.isArray(v)
    ? v.some(speaks)
    : !!v &&
      typeof v === "object" &&
      ((typeof (v as Block).do === "string" && forRoles((v as Block).do)) ||
        Object.values(v).some(speaks));
/** What a combo is, or nothing where it would do nothing. */
export function comboOf(
  id: string,
  own: readonly Favourite[],
  here: { role: boolean; expert: boolean; offers: readonly PinKind[] },
): Combo | undefined {
  const mine = own.find((v) => `own.${v.id}` === id);
  if (mine) {
    const { clip } = mine;
    if (clip.kind === "skill")
      return here.expert
        ? { id, label: mine.name, hint: "整个技能，会另加一个", own: mine }
        : undefined;
    if (!clip.blocks.length || (!here.role && speaks(clip.blocks)))
      return undefined;
    const n = clip.blocks.length;
    return {
      id,
      label: mine.name,
      hint: validPreset(clip.mechanism)
        ? "可调参数 · " + sayBlock(clip.blocks[0])
        : sayBlock(clip.blocks[0]) + (n > 1 ? ` 等 ${n} 块` : ""),
      own: mine,
    };
  }
  const v = BUILT.find((x) => x.id === id);
  if (!v || (v.role && !here.role)) return undefined;
  if (v.pin && !here.offers.some((x) => x.id === v.pin!.id)) return undefined;
  return v;
}
