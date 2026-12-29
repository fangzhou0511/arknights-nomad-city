/**
 * What a draft holds beyond a finished pack, and how one is checked before
 * it is finished. Used on the desk and by the server's side for other AIs.
 */
import type { Block } from "./blocks.ts";
import type { ModuleDef } from "./compile.ts";
import { inspect, type CardPack, type Problem } from "./pack.ts";

/**
 * Marks an author leaves on blocks while working: switched off, a remark,
 * folded away. They stay in the draft and never reach a finished pack.
 */
const MARKS = ["off", "memo", "fold", "bookRef"];
export const isRecord = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export const isBlock = (v: unknown): v is Block =>
  isRecord(v) && typeof v.do === "string";

function settle(v: unknown, keepPlaces: boolean): unknown {
  if (Array.isArray(v))
    return v.flatMap((x) =>
      isBlock(x) && x.off
        ? // A quiet stand-in, so that problems still point at the right block.
          keepPlaces
          ? [{ do: "log", text: "·" }]
          : []
        : [settle(x, keepPlaces)],
    );
  if (!isRecord(v)) return v;
  const block = isBlock(v);
  return Object.fromEntries(
    Object.entries(v)
      .filter(([key]) => !(block && MARKS.includes(key)))
      .map(([key, x]) => [key, settle(x, keepPlaces)]),
  );
}
/** The cards as they are played, without the author's marks. */
export const withoutMarks = ({
  skillBook: _book,
  series: _series,
  ...pack
}: CardPack): CardPack => ({
  ...pack,
  cards: settle(pack.cards, false) as ModuleDef[],
});
/** The same for checking: every block keeps its place. */
export const forChecking = ({
  skillBook: _book,
  series: _series,
  ...pack
}: CardPack): CardPack => ({
  ...pack,
  cards: settle(pack.cards, true) as ModuleDef[],
});

/** The same pack for checking only: blanks count as filled. */
export function faceless(pack: CardPack): CardPack {
  const key = "blank";
  const fill = <T extends { image: string }>(v: T): T =>
    v.image ? v : { ...v, image: key };
  return {
    ...pack,
    images: { ...pack.images, [key]: "data:image/png;base64,AAAA" },
    cards: pack.cards.map((c) => ({
      ...c,
      ...(c.roles ? { roles: c.roles.map(fill) } : {}),
      ...(c.facilities ? { facilities: c.facilities.map(fill) } : {}),
      ...(c.patterns ? { patterns: c.patterns.map(fill) } : {}),
      ...(c.company ? { company: fill(c.company) } : {}),
      ...(c.expert
        ? {
            expert: {
              ...fill(c.expert),
              dilemmas: c.expert.dilemmas.map(fill) as typeof c.expert.dilemmas,
            },
          }
        : {}),
    })),
  };
}

/** Pictures and sounds no card uses any more only make the file bigger. */
export function withoutSpare(pack: CardPack): CardPack {
  const text = JSON.stringify([pack.cards, pack.design]);
  return {
    ...pack,
    images: Object.fromEntries(
      Object.entries(pack.images).filter(([key]) => text.includes(`"${key}"`)),
    ),
    ...(pack.sounds
      ? {
          sounds: Object.fromEntries(
            Object.entries(pack.sounds).filter(([key]) =>
              text.includes(JSON.stringify(key)),
            ),
          ),
        }
      : {}),
  };
}
/** What still has to be put right before a pack can be used. */
export const checkDraft = (pack: CardPack): Problem[] =>
  inspect(faceless(forChecking(pack)));
