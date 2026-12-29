import {
  archive,
  knownActivity,
  pastHashes,
  pruneHistory,
  trackChanges,
  type Activity,
} from "./workshop-history.ts";
import { checkSelection } from "./workshop-check.ts";
import { bundledFans } from "./transport.ts";
import { FAN_CARDS, fanReady, fanSelection } from "../../../packages/shared/fan-cards.ts";
import {
  PACK_FORMAT,
  packHash,
  readPack,
  type CardPack,
} from "../../../packages/rules/src/mods/pack.ts";
import {
  loadedPack,
  moduleId,
  packsOf,
} from "../../../packages/rules/src/mods/register.ts";
import { forgetPack, packCards, storePacks, usePack } from "./card-packs.ts";
export type Pack = { format: "nomad-diy/1"; name: string; cards: string[] };
export const catalogue: Pack = {
  format: "nomad-diy/1",
  name: "拓荒同人合集",
  cards: fanSelection(FAN_CARDS.map((c) => c.id)),
};
function readList(v: unknown): Pack {
  const p = v as Pack;
  if (
    !p ||
    p.format !== catalogue.format ||
    Object.keys(p).length !== 3 ||
    typeof p.name !== "string" ||
    !p.name.trim() ||
    p.name.length > 32 ||
    /[\p{Cc}\p{Cf}]/u.test(p.name) ||
    !Array.isArray(p.cards) ||
    !p.cards.length
  )
    throw Error("无效的模组清单，请参考示例 JSON");
  return { format: p.format, name: p.name.trim(), cards: p.cards };
}
export function validatePack(v: unknown): Pack {
  const p = readList(v);
  const cards = fanSelection(p.cards);
  if (cards.length !== p.cards.length)
    throw Error("有重复或未支持的卡牌，请核对编号");
  return { ...p, cards };
}
const key = "nomad:diy:1";

export type Preset = {
  name: string;
  enabled: string[];
  version?: string;
  changes?: string;
  tags?: string;
};
export type Settings = {
  enabled: string[];
  stars: string[];
  presets: Preset[];
};
export type WorkshopData = Settings & {
  packs: Pack[];
  recent: string[];
  activity?: Activity[];
};
export function normalize(value: unknown): WorkshopData {
  const v = (
    Array.isArray(value) ? { packs: value } : (value ?? {})
  ) as Partial<WorkshopData>;
  const packs: Pack[] = [];
  if (Array.isArray(v.packs))
    for (const item of v.packs) {
      try {
        const pack = validatePack(item);
        if (!packs.some((p) => p.name === pack.name)) packs.push(pack);
      } catch {
        continue;
      }
    }
  const ids = (names: unknown) =>
    packs
      .filter((p) => Array.isArray(names) && names.includes(p.name))
      .map((p) => p.name);
  const presets = Array.isArray(v.presets)
    ? v.presets
        .filter((p) => typeof p?.name === "string" && p.name.trim())
        .map((p) => ({
          name: p.name,
          enabled: ids(p.enabled),
          ...(typeof p.version === "string" && p.version
            ? { version: p.version.slice(0, 24) }
            : {}),
          ...(typeof p.changes === "string" && p.changes
            ? { changes: p.changes.slice(0, 300) }
            : {}),
          ...(typeof p.tags === "string" && p.tags
            ? { tags: p.tags.slice(0, 64) }
            : {}),
        }))
    : [];
  const activity = knownActivity(v, new Set(packs.map((p) => p.name)));
  return {
    ...(activity.length ? { activity } : {}),
    packs,
    recent: ids(v.recent),
    enabled: ids(v.enabled),
    stars: ids(v.stars),
    presets,
  };
}
export function readWorkshop() {
  try {
    return normalize(JSON.parse(localStorage.getItem(key) ?? "[]"));
  } catch {
    return normalize([]);
  }
}
const changed = "本地库已更新，请刷新页面后再试";
/** A tab may not have registered packs installed elsewhere since startup.
 * A partial catalogue is fine for display, never for writing or pruning. */
export function workshopSnapshot(expected?: WorkshopData) {
  const snapshot = localStorage.getItem(key);
  let raw: unknown;
  try {
    raw = JSON.parse(snapshot ?? "[]");
  } catch {
    throw Error("本地库清单无法读取，未改动本地内容");
  }
  const packs = Array.isArray(raw) ? raw : (raw as WorkshopData | null)?.packs;
  const data = normalize(raw);
  if (
    !Array.isArray(packs) ||
    packs.length !== data.packs.length ||
    (expected && JSON.stringify(data) !== JSON.stringify(expected))
  )
    throw Error(changed);
  const check = () => {
    if (localStorage.getItem(key) !== snapshot) throw Error(changed);
  };
  return { data, check };
}
export const currentWorkshop = () => workshopSnapshot().data;
/** On a failed publish it is safer to leave a body behind than to remove
 * one claimed by another tab whose catalogue we cannot yet read. */
export function usedPacks(candidates: Map<string, CardPack>) {
  try {
    return new Set(currentWorkshop().packs.flatMap((p) => packsOf(p.cards)));
  } catch {
    return new Set(candidates.keys());
  }
}
export function library() {
  return readWorkshop().packs;
}
export function installed() {
  // Each pack is already validated. Only a game selection is limited to one scenario.
  return [...new Set(library().flatMap((p) => p.cards))];
}
export function availableForRoom() {
  const have = installed();
  if (!bundledFans) return have;
  const cards = new Set(have);
  for (const { id } of FAN_CARDS)
    if (fanReady(id) && !id.startsWith("mod-")) cards.add(id);
  return [...cards];
}
export function defaults(state = readWorkshop()) {
  return fanSelection(
    state.packs
      .filter((p) => state.enabled.includes(p.name))
      .flatMap((p) => p.cards),
  );
}
export function saveWorkshop(data: WorkshopData, expected?: WorkshopData) {
  if (data.packs.length > 32) throw Error("最多安装 32 个模组");
  const { data: previous, check } = workshopSnapshot(expected);
  const normalized = normalize(data);
  if (normalized.packs.length !== data.packs.length) throw Error(changed);
  const seen = new Set(normalized.activity?.map((r) => r.name));
  trackChanges(
    normalized,
    normalized.packs
      .filter(
        (p) =>
          !seen.has(p.name) &&
          !previous.packs.some((old) => old.name === p.name),
      )
      .map((p) => p.name),
    [],
  );
  const next = normalize(normalized);
  check();
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    throw Error("无法写入本地库，请允许浏览器存储");
  }
  return next;
}
/** The entry of a list that already holds exactly these cards. */
export const sameCards = (packs: Pack[], cards: string[]) =>
  packs.find((p) => p.cards.join() === cards.join());
/** Adds packs; one with the cards of another only points at that one. */
export function installMany(items: unknown[], expected?: WorkshopData) {
  if (!items.length) throw Error("清单为空");
  const { data, check } = workshopSnapshot(expected);
  data.recent = [];
  addLists(data, items);
  check();
  return saveWorkshop(data);
}
function addLists(
  data: WorkshopData,
  items: unknown[],
  before = data.packs,
  pending = new Map<string, CardPack>(),
) {
  const names = new Set(data.recent);
  const taken = new Set(data.packs.map((p) => p.name));
  const local = new Set(before.flatMap((p) => packsOf(p.cards)));
  for (const item of items) {
    const list = readList(item);
    if (taken.has(list.name)) throw Error("模组重名：" + list.name);
    taken.add(list.name);
    // A preview or a pack borrowed in another room won't survive a reload.
    for (const hash of packsOf(list.cards)) {
      if (local.has(hash)) continue;
      const pack = pending.get(hash);
      if (!pack) throw Error("清单缺少对应的卡包，请一起导入");
      usePack(pack);
      local.add(hash);
    }
    const pack = validatePack(list);
    const same = sameCards(data.packs, pack.cards);
    if (!same) data.packs.push(pack);
    names.add((same ?? pack).name);
  }
  data.recent = [...names];
}
/** The card pack an entry of the list stands for, if it came from one. */
export function cardPackOf(pack: Pack): CardPack | undefined {
  const [hash, ...more] = packsOf(pack.cards);
  const source = hash && !more.length ? loadedPack(hash) : undefined;
  if (source?.name.trim() !== pack.name) return;
  return sameCards([pack], fanSelection(packCards(source, hash)))
    ? source
    : undefined;
}
export const isCardPack = (value: unknown) =>
  (value as CardPack | null)?.format === PACK_FORMAT;
/** Packs no entry uses any more give their room back. */
export async function dropUnusedPacks(before: Pack[]) {
  const { data, check } = workshopSnapshot();
  const used = new Set(data.packs.flatMap((p) => packsOf(p.cards)));
  for (const hash of new Set(before.flatMap((p) => packsOf(p.cards)))) {
    check();
    if (!used.has(hash)) await forgetPack(hash);
  }
}
/** Keep the exact selection shown for confirmation, including the old
 * catalogue. A second tab may write while the dialog or IndexedDB waits. */
export function planInstall(
  items: unknown[],
  expected?: WorkshopData,
  preset?: Preset,
) {
  if (!items.length && !preset) throw Error("清单为空");
  const { data, check } = workshopSnapshot(expected);
  const previousHistory = pastHashes(data);
  const before = [...data.packs];
  const packs = new Map<string, CardPack>();
  const updates: { old: CardPack; next: CardPack }[] = [];
  const fresh: string[] = [];
  data.recent = [];
  for (const value of items.filter(isCardPack)) {
    const next = readPack(value);
    const name = next.name.trim();
    if (data.recent.includes(name))
      throw Error("同一批里有重名的卡包：" + name);
    data.recent.push(name);
    const at = data.packs.findIndex((p) => p.name === name);
    const hash = packHash(next);
    if (at >= 0) {
      const current = data.packs[at];
      const old = cardPackOf(current);
      if (!old) throw Error("模组重名：" + name + "，请给卡包换个名字");
      if (packsOf(current.cards)[0] === hash) continue;
      updates.push({ old, next });
    } else {
      fresh.push(name);
      data.enabled.push(name);
    }
    packs.set(hash, next);
    data.packs[at < 0 ? data.packs.length : at] = readList({
      format: catalogue.format,
      name,
      cards: packCards(next, hash),
    });
  }
  if (data.packs.length > 32) throw Error("最多安装 32 个模组");
  addLists(
    data,
    items.filter((v) => !isCardPack(v)),
    before,
    packs,
  );
  if (data.packs.length > 32) throw Error("最多安装 32 个模组");
  const paused: string[] = [];
  if (preset) {
    if (
      !preset.enabled.length ||
      preset.enabled.some((name) => !data.packs.some((p) => p.name === name))
    )
      throw Error("整合包预设缺少模组");
    data.presets = [
      ...data.presets.filter((p) => p.name !== preset.name),
      preset,
    ];
    if (data.presets.length > 32) throw Error("最多保存 32 个预设");
    data.enabled = preset.enabled;
    data.recent = [...new Set([...data.recent, ...preset.enabled])];
  } else {
    const scripts = new Set(
      FAN_CARDS.filter((c) => c.category === "scenario").map((c) => c.id),
    );
    for (const [hash, pack] of packs)
      for (const card of pack.cards)
        if (card.kind === "scenario") scripts.add(moduleId(hash, card.id));
    const scenario = (p: Pack) => p.cards.findLast((id) => scripts.has(id));
    const enabled = data.packs.filter(
      (p) => data.enabled.includes(p.name) && scenario(p),
    );
    const keep = enabled.find((p) => !fresh.includes(p.name)) ?? enabled[0];
    for (const p of enabled)
      if (scenario(p) !== scenario(keep) && fresh.includes(p.name))
        paused.push(p.name);
    data.enabled = data.enabled.filter((name) => !paused.includes(name));
  }
  const existing = data.recent.filter(
    (name) =>
      before.some((p) => p.name === name) &&
      !updates.some(({ next }) => next.name.trim() === name),
  );
  return {
    updates,
    paused,
    fresh,
    existing,
    async commit() {
      check();
      for (const pack of packs.values()) usePack(pack);
      for (const p of data.packs) {
        if (!data.recent.includes(p.name)) continue;
        p.cards = fanSelection(p.cards);
        validatePack(p);
      }
      const blocked = checkSelection(
        data.packs.filter((p) => data.enabled.includes(p.name)),
      ).blocked;
      if (blocked.length) throw Error(blocked.join("。"));
      trackChanges(data, [], updates);
      await archive(updates.map((v) => v.old));
      let saved: WorkshopData;
      try {
        saved = await storePacks(
          packs,
          () => {
            check();
            return saveWorkshop(data);
          },
          () => usedPacks(packs),
        );
      } catch (error) {
        await pruneHistory(
          updates.map((v) => packHash(v.old)),
          currentWorkshop,
        ).catch(() => {});
        throw error;
      }
      await pruneHistory(previousHistory, currentWorkshop).catch(() => {});
      // A failed cleanup must not turn an installed batch into a reported failure.
      if (updates.length) await dropUnusedPacks(before).catch(() => {});
      return saved;
    },
  };
}
/** Keeps the cards chosen for a room; all of them are the collection. */
export function install(pack: Pack) {
  const all =
    sameCards([catalogue], fanSelection(pack.cards)) &&
    !library().some((p) => p.name === catalogue.name);
  return installMany([all ? catalogue : pack]).packs;
}
