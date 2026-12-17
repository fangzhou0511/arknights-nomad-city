import { FAN_CARDS, fanSelection } from "../../../packages/shared/fan-cards.ts";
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
  return fanSelection(library().flatMap((p) => p.cards));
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
export function installMany(items: unknown[]) {
  const data = readWorkshop();
  if (!items.length) throw Error("清单为空");
  for (const item of items) {
    const pack = validatePack(item);
    if (data.packs.some((p) => p.name === pack.name))
      throw Error("模组重名：" + pack.name);
    data.packs.push(pack);
  }
  data.recent = data.packs.slice(-items.length).map((p) => p.name);
  return saveWorkshop(data);
}
export function install(pack: Pack) {
  return installMany([pack]).packs;
}
