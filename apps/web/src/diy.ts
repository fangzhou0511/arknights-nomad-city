import { FAN_CARDS, fanSelection } from "../../../packages/shared/fan-cards.ts";
import {
  PACK_FORMAT,
  readPack,
  type CardPack,
} from "../../../packages/rules/src/mods/pack.ts";
import {
  loadedPack,
  packsOf,
} from "../../../packages/rules/src/mods/register.ts";
import { forgetPack, keepPack, packCards } from "./card-packs.ts";
export type Pack = { format: "nomad-diy/1"; name: string; cards: string[] };
export const catalogue: Pack = {
  format: "nomad-diy/1",
  name: "拓荒同人合集",
  cards: fanSelection(FAN_CARDS.map((c) => c.id)),
};
export function validatePack(v: unknown): Pack {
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
  const cards = fanSelection(p.cards);
  if (cards.length !== p.cards.length)
    throw Error("有重复或未支持的卡牌，请核对编号");
  return { format: p.format, name: p.name.trim(), cards };
}
const key = "nomad:diy:1";

export type Settings = {
  enabled: string[];
  stars: string[];
  presets: { name: string; enabled: string[] }[];
};
export type WorkshopData = Settings & { packs: Pack[]; recent: string[] };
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
        .map((p) => ({ name: p.name, enabled: ids(p.enabled) }))
    : [];
  return {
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
export function library() {
  return readWorkshop().packs;
}
export function installed() {
  // Each pack is already validated. Only a game selection is limited to one scenario.
  return [...new Set(library().flatMap((p) => p.cards))];
}
export function defaults(state = readWorkshop()) {
  return fanSelection(
    state.packs
      .filter((p) => state.enabled.includes(p.name))
      .flatMap((p) => p.cards),
  );
}
export function saveWorkshop(data: WorkshopData) {
  if (data.packs.length > 32) throw Error("最多安装 32 个模组");
  const next = normalize(data);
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
export function installMany(items: unknown[]) {
  const data = readWorkshop();
  if (!items.length) throw Error("清单为空");
  const names = new Set<string>();
  for (const item of items) {
    const pack = validatePack(item);
    if (data.packs.some((p) => p.name === pack.name))
      throw Error("模组重名：" + pack.name);
    const same = sameCards(data.packs, pack.cards);
    if (!same) data.packs.push(pack);
    names.add((same ?? pack).name);
  }
  data.recent = [...names];
  return saveWorkshop(data);
}
/** The card pack an entry of the list stands for, if it came from one. */
export function cardPackOf(pack: Pack): CardPack | undefined {
  const [hash, ...more] = packsOf(pack.cards);
  return hash && !more.length && pack.cards.every((id) => id.includes(hash))
    ? loadedPack(hash)
    : undefined;
}
export const isCardPack = (value: unknown) =>
  (value as CardPack | null)?.format === PACK_FORMAT;
/** Packs no entry uses any more give their room back. */
export async function dropUnusedPacks(before: Pack[]) {
  const used = new Set(library().flatMap((p) => packsOf(p.cards)));
  for (const hash of new Set(before.flatMap((p) => packsOf(p.cards))))
    if (!used.has(hash)) await forgetPack(hash);
}
/** Puts a card pack in the workshop, or a newer one in its old place. */
export async function installCardPack(value: unknown) {
  const pack = readPack(value);
  const data = readWorkshop();
  const name = pack.name.trim();
  const at = data.packs.findIndex((p) => p.name === name);
  if (at >= 0 && !cardPackOf(data.packs[at]))
    throw Error("模组重名：" + name + "，请给卡包换个名字");
  if (at < 0 && data.packs.length >= 32) throw Error("最多安装 32 个模组");
  const hash = await keepPack(pack);
  const item: Pack = {
    format: catalogue.format,
    name,
    cards: fanSelection(packCards(pack, hash)),
  };
  const before = data.packs;
  data.packs =
    at >= 0
      ? data.packs.map((p, i) => (i === at ? item : p))
      : [...data.packs, item];
  data.recent = [name];
  if (at < 0) data.enabled = [...data.enabled, name];
  const saved = saveWorkshop(data);
  await dropUnusedPacks(before);
  return saved;
}
/** Keeps the cards chosen for a room; all of them are the collection. */
export function install(pack: Pack) {
  const all =
    sameCards([catalogue], fanSelection(pack.cards)) &&
    !library().some((p) => p.name === catalogue.name);
  return installMany([all ? catalogue : pack]).packs;
}
