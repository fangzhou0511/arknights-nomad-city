import {
  packHash,
  readPack,
  LIMITS,
  type CardPack,
} from "../../../packages/rules/src/mods/pack.ts";
import {
  loadedPack,
  packsOf,
} from "../../../packages/rules/src/mods/register.ts";
import { fanSelection } from "../../../packages/shared/fan-cards.ts";
import { packCards, usePack } from "./card-packs.ts";
import {
  planInstall,
  validatePack,
  sameCards,
  type Pack,
  type Preset,
  type WorkshopData,
} from "./diy.ts";
import { checkSelection } from "./workshop-check.ts";

export const BUNDLE = "nomad-bundle/1";
type Dependency = { name: string; hash: string; body?: CardPack };
type Bundle = {
  format: typeof BUNDLE;
  preset: Omit<Preset, "enabled">;
  groups: Pack[];
  dependencies: Dependency[];
};
export const bundleBytes = LIMITS.bytes * 4;
export const hasBundle = (item: unknown) => (item as Bundle)?.format === BUNDLE;
const ids = (groups: Pack[]) => packsOf(groups.flatMap((v) => v.cards));
export function requirements(groups: Pack[]) {
  return ids(groups).map((hash) => {
    const pack = loadedPack(hash);
    if (!pack) throw Error("找不到卡包 " + hash);
    return { hash, name: pack.name, pack };
  });
}
function clean(value: unknown, max: number) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    /[\p{Cc}\p{Cf}]/u.test(value)
  )
    throw Error("整合包文字过长或有特殊字符");
  return value.trim();
}
function metadata(input: Bundle["preset"]) {
  const name = clean(input?.name, 24);
  if (!name) throw Error("请填写预设名称");
  return {
    name,
    ...(input.version !== undefined
      ? { version: clean(input.version, 24) }
      : {}),
    ...(input.changes !== undefined
      ? { changes: clean(input.changes, 300) }
      : {}),
    ...(input.tags !== undefined ? { tags: clean(input.tags, 64) } : {}),
  };
}
/** An explicit allowlist, with dependency bodies opt-in even for packs without pictures. */
export function bundleText(
  info: Bundle["preset"],
  groups: Pack[],
  allowed: string[] = [],
) {
  if (!groups.length) throw Error("请先启用模组");
  const blocked = checkSelection(groups).blocked;
  if (blocked.length) throw Error(blocked.join("。"));
  const file: Bundle = {
    format: BUNDLE,
    preset: metadata(info),
    groups: groups.map(({ name, format, cards }) => ({ name, format, cards })),
    dependencies: requirements(groups).map(({ name, hash, pack }) => ({
      name,
      hash,
      ...(allowed.includes(hash) ? { body: readPack(pack) } : {}),
    })),
  };
  const text = JSON.stringify(file);
  if (new TextEncoder().encode(text).length > bundleBytes)
    throw Error("整合包超过 32 MiB，请减少随包内容");
  return text;
}
export function capabilities(pack: CardPack) {
  const features: string[] = [];
  const cards = JSON.stringify(pack.cards);
  if (/"do":"if"/.test(cards) && /"every":/.test(cards))
    features.push("累计触发（V55 起）");
  if (pack.cards.some((c) => c.scenario?.maps?.length))
    features.push("自制地图");
  if (pack.cards.some((c) => c.scenario?.goods?.length))
    features.push("自定资源");
  if (
    pack.cards.some((c) => Object.values(c.zones ?? {}).some((z) => z.variable))
  )
    features.push("自定义变量");
  if (/"do":"signal"|"listen":\[|"shared":true/.test(cards))
    features.push("跨卡联动");
  if (/"countdown":true|"meter":true/.test(cards))
    features.push("倒计时或进度条");
  if (/"do":"call"/.test(cards) && /"argument":/.test(cards))
    features.push("段落传参");
  if (pack.cards.some((c) => c.decks?.length)) features.push("自定义牌堆");
  if (pack.cards.some((c) => c.economy)) features.push("自定义经济");
  if (pack.cards.some((c) => c.statuses?.length || c.reactions?.length))
    features.push("状态或结算前规则");
  if (pack.cards.some((c) => c.scenario?.quests?.length))
    features.push("剧情任务");
  if (pack.cards.some((c) => c.panel)) features.push("对局面板");
  if (
    /"do":"(?:routeGate|regionGate|siteBuilding|siteYield|regionGrant)"/.test(
      cards,
    )
  )
    features.push("动态地图");
  if (/"layout":\{/.test(cards)) features.push("自由牌面");
  if (pack.sounds && Object.keys(pack.sounds).length) features.push("音效");
  return features;
}
/** Resolve pinned bodies from this file or the installed catalogue only. */
export function planBundle(input: unknown, saved: WorkshopData) {
  const file = input as Bundle;
  if (
    !hasBundle(file) ||
    !Array.isArray(file.groups) ||
    file.groups.length < 1 ||
    file.groups.length > 32 ||
    !Array.isArray(file.dependencies) ||
    file.dependencies.length > 32
  )
    throw Error("整合包格式不支持或超过 32 组");
  const info = metadata(file.preset);
  const local = new Set(ids(saved.packs)),
    seen = new Set<string>(),
    waiting: string[] = [];
  const bodies: CardPack[] = [];
  const notes: string[] = [];
  for (const dep of file.dependencies) {
    const name = clean(dep?.name, 32);
    if (
      !name ||
      typeof dep.hash !== "string" ||
      !/^[a-f0-9]{16}$/.test(dep.hash) ||
      seen.has(dep.hash)
    )
      throw Error("依赖编号无效或重复");
    seen.add(dep.hash);
    const pack =
      dep.body === undefined
        ? local.has(dep.hash)
          ? loadedPack(dep.hash)
          : undefined
        : readPack(dep.body);
    if (!pack) {
      waiting.push(name + " · " + dep.hash);
      continue;
    }
    if (pack.name.trim() !== name || packHash(pack) !== dep.hash)
      throw Error("依赖内容或编号不一致，请核对「" + name + "」");
    if (dep.body !== undefined && !local.has(dep.hash)) bodies.push(pack);
    notes.push(
      [
        name,
        dep.hash,
        dep.body !== undefined ? "随包" : "已安装",
        ...capabilities(pack),
      ].join(" · "),
    );
  }
  if (waiting.length)
    throw Error("缺少依赖，请先安装对应版本。" + waiting.join("、"));
  for (const group of file.groups)
    if (
      !Array.isArray(group?.cards) ||
      group.cards.length > 1280 ||
      !group.cards.every((id) => typeof id === "string")
    )
      throw Error("整合包选卡清单无效");
  const hashes = ids(file.groups);
  if (hashes.length !== seen.size || hashes.some((h) => !seen.has(h)))
    throw Error("选卡与声明的依赖不符");
  for (const pack of bodies) usePack(pack);
  const groups = file.groups.map(validatePack);
  if (new Set(groups.map((p) => p.name)).size !== groups.length)
    throw Error("整合包中模组重名");
  const review = checkSelection(groups);
  if (review.blocked.length) throw Error(review.blocked.join("。"));
  const available = saved.packs.filter(
    (p) => !bodies.some((pack) => pack.name.trim() === p.name),
  );
  for (const body of bodies)
    available.push({
      format: "nomad-diy/1",
      name: body.name.trim(),
      cards: fanSelection(packCards(body)),
    });
  const lists: Pack[] = [];
  const enabled = groups.map((group) => {
    const same = sameCards(available, group.cards);
    if (same) return same.name;
    if (available.some((p) => p.name === group.name))
      throw Error("模组重名，请先核对「" + group.name + "」");
    available.push(group);
    lists.push(group);
    return group.name;
  });
  const preset = { ...info, enabled: [...new Set(enabled)] };
  const plan = planInstall([...bodies, ...lists], saved, preset);
  const preview = [
    info.version,
    info.tags,
    info.changes,
    "启用 " + preset.enabled.join("、") + "，共 " + review.final.length + " 项",
    ...notes,
    ...review.notes,
    ...review.repeats,
    saved.presets.some((p) => p.name === info.name)
      ? "将覆盖同名预设"
      : "将新增预设",
  ]
    .filter(Boolean)
    .join("。");
  return { ...plan, preview, preset };
}
