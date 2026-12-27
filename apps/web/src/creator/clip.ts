/** Cards and blocks on their way from one pack to another. */
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import {
  LIMITS,
  type CardPack,
} from "../../../../packages/rules/src/mods/pack.ts";
import { box } from "./creator-store.ts";
import { adopt } from "./model.ts";
import type { SkillData } from "./skills.ts";

type Files = { images: Record<string, string>; sounds: Record<string, string> };
import { detached, resolveClip } from "./clip-dependencies.ts";
import type { Preset } from "./mechanisms.ts";
export type BlockClip = {
  /** Optional editing defaults for the palette, with playable blocks for older versions. */
  mechanism?: Preset;
  kind: "blocks";
  blocks: Block[];
  sounds: Record<string, string>;
  /** Records, written pieces and formulas the blocks speak of. */
  zones?: ModuleDef["zones"];
  parts?: ModuleDef["parts"];
  components?: ModuleDef["components"];
  formulas?: ModuleDef["formulas"];
  pieces?: ModuleDef["pieces"];
};
export type CardClip = { kind: "cards"; cards: ModuleDef[] } & Files;
/** One skill of an entrepreneur, with the same company as blocks have. */
export type SkillClip = Omit<BlockClip, "kind" | "blocks"> & {
  kind: "skill";
  skill: SkillData;
};
export type Clip = BlockClip | CardClip | SkillClip;
export const CLIP_FORMAT = "nomad-clip/1";

const isRecord = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v);
function strings(v: unknown, out = new Set<string>()) {
  if (typeof v === "string") out.add(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (isRecord(v)) Object.values(v).forEach((x) => strings(x, out));
  return out;
}
const only = <T>(all: Record<string, T> | undefined, keys: Set<string>) =>
  Object.fromEntries(Object.entries(all ?? {}).filter(([k]) => keys.has(k)));

export function clipCards(
  pack: CardPack,
  cards: readonly ModuleDef[],
): CardClip {
  const said = strings(cards);
  return {
    kind: "cards",
    cards: detached([...cards]),
    images: only(pack.images, said),
    sounds: only(pack.sounds, said),
  };
}
const EXTRAS = ["zones", "parts", "components", "formulas", "pieces"] as const;
export function clipBlocks(
  pack: CardPack,
  def: ModuleDef,
  blocks: readonly Block[],
): BlockClip {
  const clip: BlockClip = {
    kind: "blocks",
    blocks: detached([...blocks]),
    sounds: {},
  };
  // A piece may speak of further records, so look until nothing is added.
  for (let size = -1; ;) {
    const said = [
      ...strings([clip.blocks, clip.parts, clip.components, clip.formulas, clip.pieces]),
    ];
    const words = new Set(said.flatMap((v) => v.match(/[\p{L}\p{N}_-]+/gu)));
    for (const name of said) words.add(name);
    for (const key of EXTRAS) {
      const found = only<any>(def[key], words as Set<string>);
      if (Object.keys(found).length) clip[key] = detached(found);
    }
    const now = EXTRAS.reduce(
      (n, key) => n + Object.keys(clip[key] ?? {}).length,
      0,
    );
    if (now === size) break;
    size = now;
  }
  clip.sounds = only(
    pack.sounds,
    strings([clip.blocks, clip.parts, clip.pieces]),
  );
  return clip;
}

export function clipSkill(
  pack: CardPack,
  def: ModuleDef,
  skill: SkillData,
): SkillClip {
  // What it speaks of may stand in its conditions as well as in its blocks.
  const {
    blocks,
    kind: _,
    ...more
  } = clipBlocks(pack, def, [skill as unknown as Block]);
  return { kind: "skill", skill: blocks[0] as unknown as SkillData, ...more };
}
/** The skill ready for a card, with what the card and pack still lack. */
export function placeSkill(pack: CardPack, def: ModuleDef, clip: SkillClip) {
  const { blocks, ...more } = placeBlocks(pack, def, {
    ...clip,
    kind: "blocks",
    blocks: [clip.skill as unknown as Block],
  });
  return { ...more, skill: blocks[0] as unknown as SkillData };
}

const PICTURES = ["image", "back", "avatar", "bust", "art"];
/** Says new names for pictures and sounds wherever a card uses the old. */
function rename<T>(
  v: T,
  images: Map<string, string>,
  sounds: Map<string, string>,
): T {
  const go = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(go);
    if (!isRecord(x)) return x;
    return Object.fromEntries(
      Object.entries(x).map(([key, value]) => [
        key,
        typeof value !== "string"
          ? go(value)
          : PICTURES.includes(key) && images.has(value)
            ? images.get(value)
            : key === "name" && x.do === "sound" && sounds.has(value)
              ? sounds.get(value)
              : value,
      ]),
    );
  };
  return go(v) as T;
}
/** Puts files beside those already there, under new names where they clash. */
function merge(
  mine: Record<string, string>,
  theirs: Record<string, string>,
  most: number,
) {
  const all = { ...mine };
  const names = new Map<string, string>();
  for (const [name, data] of Object.entries(theirs)) {
    let next = name;
    for (let n = 2; Object.hasOwn(all, next) && all[next] !== data; n++)
      next = `${name.slice(0, most - 1 - String(n).length)}-${n}`;
    all[next] = data;
    if (next !== name) names.set(name, next);
  }
  return { all, names };
}
const withSounds = (pack: CardPack, sounds: Record<string, string>) =>
  Object.keys(sounds).length ? { ...pack, sounds } : pack;

/** The pack with the brought cards at its end. */
export function placeCards(pack: CardPack, clip: CardClip): CardPack {
  if (pack.cards.length + clip.cards.length > LIMITS.cards)
    throw new Error(`一个卡包最多 ${LIMITS.cards} 项，放不下这么多`);
  const images = merge(pack.images, clip.images, 40);
  const sounds = merge(pack.sounds ?? {}, clip.sounds, 16);
  let next = withSounds({ ...pack, images: images.all }, sounds.all);
  const replaced = new Set(pack.cards.map((c) => c.replaces));
  const companies = new Map<string, string>();
  for (const card of clip.cards) {
    const copy = rename(detached(card), images.names, sounds.names);
    // One pack stands in for an official card only once.
    if (copy.replaces && replaced.has(copy.replaces))
      throw new Error(`卡包里已经有一张替换「${copy.name}」的卡`);
    if (copy.replaces) replaced.add(copy.replaces);
    const own = adopt(next, copy);
    if (copy.company && own.company!.id !== copy.company.id)
      companies.set(copy.company.id, own.company!.id);
    next = { ...next, cards: [...next.cards, own] };
  }
  if (!companies.size) return next;
  // Cards that came along speak of a company by the name it had before.
  const cards = next.cards.map((card, i) =>
    i < pack.cards.length
      ? card
      : (JSON.parse(
          JSON.stringify(card).replace(/card\('([a-z0-9-]+)'\)/g, (all, id) =>
            companies.has(id) && id !== card.company?.id
              ? `card('${companies.get(id)}')`
              : all,
          ),
        ) as ModuleDef),
  );
  return { ...next, cards };
}
/** The blocks ready for a card, with what the card and pack still lack. */
export function placeBlocks(pack: CardPack, def: ModuleDef, raw: BlockClip) {
  const sounds = merge(pack.sounds ?? {}, raw.sounds ?? {}, 16);
  const { clip, problem } = resolveClip(
    def,
    rename(detached(raw), new Map(), sounds.names),
  );
  if (problem)
    return {
      pack,
      def,
      blocks: [] as Block[],
      brought: [] as string[],
      problem,
    };
  const card = { ...def };
  const brought: string[] = [];
  for (const key of EXTRAS) {
    const extra = Object.entries(clip[key] ?? {}).filter(
      ([name]) => !Object.hasOwn(def[key] ?? {}, name),
    );
    if (!extra.length) continue;
    const list = Object.fromEntries(extra);
    (card as any)[key] = { ...def[key], ...structuredClone(list) };
    brought.push(
      ...extra.map(([name, v]) =>
        key === "pieces" ? (v as { label: string }).label : name,
      ),
    );
  }
  return {
    pack: withSounds(pack, sounds.all),
    def: card,
    blocks: clip.blocks,
    problem,
    brought,
  };
}

let held: Clip | null = null;
const watchers = new Set<() => void>();
export const clipboard = {
  get: () => held,
  watch(run: () => void) {
    watchers.add(run);
    return () => void watchers.delete(run);
  },
  tell: () => watchers.forEach((run) => run()),
  /** Kept for other drafts, other tabs and the next visit. */
  put(clip: Clip) {
    held = clip;
    watchers.forEach((run) => run());
    void box.put("kept", "clipboard", clip).catch(() => {});
    // As text too, to be sent to somebody else; not every page may do so.
    void navigator.clipboard?.writeText(clipText(clip)).catch(() => {});
  },
  async load() {
    held = (await box.get<Clip>("kept", "clipboard")) ?? held;
    watchers.forEach((run) => run());
  },
};
export const clipText = (clip: Clip) =>
  JSON.stringify({ format: CLIP_FORMAT, ...clip });

/** Blocks or a whole skill an author keeps for later, under a name. */
export type Favourite = {
  id: string;
  name: string;
  clip: BlockClip | SkillClip;
};
let own: Favourite[] = [];
export const favourites = {
  get: () => own,
  watch: clipboard.watch,
  async load() {
    own = (await box.get<Favourite[]>("kept", "favourites")) ?? own;
    watchers.forEach((run) => run());
  },
  async set(next: Favourite[]) {
    own = next;
    watchers.forEach((run) => run());
    await box.put("kept", "favourites", next);
  },
  /** Adds what is not there yet; answers how many that were. */
  async add(more: readonly Favourite[]) {
    const have = new Set(own.map((v) => JSON.stringify([v.name, v.clip])));
    const fresh = more.filter(
      (v) => !have.has(JSON.stringify([v.name, v.clip])),
    );
    if (fresh.length) await favourites.set([...own, ...fresh]);
    return fresh.length;
  },
};
