/** Earlier states of a draft, to go back to. */
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import type { SavedTest } from "./bench.ts";
import { box } from "./creator-store.ts";

export type Version = {
  draft: string;
  at: number;
  /** Why it was kept, in words. */
  name: string;
  /** Kept by the desk itself: the oldest of these go first. */
  auto?: boolean;
  tests: SavedTest[];
  pack: CardPack;
};
/** On the shelf, pictures and sounds are kept once for all versions. */
type Stored = Omit<Version, "pack"> & { pack: CardPack };
const AUTO = 25;
const NAMED = 40;

/** A name for a long text by its contents, good enough to tell two apart. */
export function mark(text: string) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${text.length}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
const refer = (all: Record<string, string>) =>
  Object.fromEntries(Object.entries(all).map(([k, v]) => [k, mark(v)]));
const key = (draft: string, at: number) =>
  `${draft}/${String(at).padStart(15, "0")}`;
const stored = (draft: string) => box.under<Stored>("versions", `${draft}/`);
const refs = (v: Stored) => [
  ...Object.values(v.pack.images),
  ...Object.values(v.pack.sounds ?? {}),
];

/** One at a time: clearing up must not meet a version half written. */
let line: Promise<unknown> = Promise.resolve();
function inLine<T>(work: () => Promise<T>): Promise<T> {
  const next = line.then(work, work);
  line = next.catch(() => {});
  return next;
}
/** Keeps the draft as it is now, unless nothing changed since the last one. */
export const keepVersion = (
  draft: string,
  name: string,
  pack: CardPack,
  tests: SavedTest[],
  auto = false,
) => inLine(() => keep(draft, name, pack, tests, auto));
async function keep(
  draft: string,
  name: string,
  pack: CardPack,
  tests: SavedTest[],
  auto: boolean,
): Promise<boolean> {
  const small: CardPack = {
    ...pack,
    images: refer(pack.images),
    ...(pack.sounds ? { sounds: refer(pack.sounds) } : {}),
  };
  const before = await stored(draft);
  const last = before.at(-1);
  if (last && JSON.stringify(last.pack) === JSON.stringify(small)) {
    // A wish to keep it still counts when the desk was quicker.
    if (auto || !last.auto) return false;
    await box.put("versions", key(draft, last.at), { ...last, name, auto });
    return true;
  }
  const have = new Set(await box.keys("pictures"));
  for (const data of [
    ...Object.values(pack.images),
    ...Object.values(pack.sounds ?? {}),
  ])
    if (!have.has(mark(data))) await box.put("pictures", mark(data), data);
  const at = Math.max(Date.now(), (last?.at ?? 0) + 1);
  await box.put("versions", key(draft, at), {
    draft,
    at,
    name,
    ...(auto ? { auto } : {}),
    tests,
    pack: small,
  } satisfies Stored);
  const all = await stored(draft);
  const old = [
    ...all.filter((v) => v.auto).slice(0, -AUTO),
    ...all.filter((v) => !v.auto).slice(0, -NAMED),
  ];
  for (const v of old) await box.drop("versions", key(draft, v.at));
  if (old.length) await sweep();
  return true;
}
/** Newest first, with their pictures back in place. */
export const versionsOf = (draft: string) => inLine(() => read(draft));
async function read(draft: string): Promise<Version[]> {
  const list = await stored(draft);
  const pictures = new Map<string, string>();
  for (const ref of new Set(list.flatMap(refs)))
    pictures.set(ref, (await box.get<string>("pictures", ref)) ?? "");
  const back = (all: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(all).map(([k, v]) => [k, pictures.get(v) ?? ""]),
    );
  return list.reverse().map((v) => ({
    ...v,
    pack: {
      ...v.pack,
      images: back(v.pack.images),
      ...(v.pack.sounds ? { sounds: back(v.pack.sounds) } : {}),
    },
  }));
}
export const dropVersions = (draft: string, at?: number) =>
  inLine(async () => {
    for (const v of await stored(draft))
      if (at === undefined || v.at === at)
        await box.drop("versions", key(draft, v.at));
    await sweep();
  });
/** Pictures no version shows any more give their room back. */
async function sweep() {
  const used = new Set((await box.under<Stored>("versions", "")).flatMap(refs));
  for (const ref of await box.keys("pictures"))
    if (!used.has(ref)) await box.drop("pictures", ref);
}
