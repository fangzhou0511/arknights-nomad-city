import {
  packHash,
  readPack,
  type CardPack,
} from "../../../packages/rules/src/mods/pack.ts";
import { packsOf } from "../../../packages/rules/src/mods/register.ts";
import { storePacks, usePack } from "./card-packs.ts";
import {
  saveWorkshop,
  usedPacks,
  validatePack,
  workshopSnapshot,
  type WorkshopData,
  type Pack,
  type Preset,
} from "./diy.ts";
import { bundleBytes, requirements } from "./workshop-bundle.ts";
import { checkSelection } from "./workshop-check.ts";
import { newId } from "./creator/model.ts";

export const libraryFormat = "nomad-library/1";
type Manifest = Pick<
  WorkshopData,
  "packs" | "enabled" | "stars" | "presets" | "recent"
>;
type Volume = {
  format: typeof libraryFormat;
  id: string;
  index: number;
  count: number;
  manifest?: Manifest;
  bodies: CardPack[];
};
export const isLibraryFile = (v: unknown) =>
  (v as Volume | null)?.format === libraryFormat;
export type Part = { name: string; text: string };
const bytes = (text: string) => new TextEncoder().encode(text).length;

// Split on whole records only. A saved selection with no card body has the
// tighter import limit, so it travels separately from the large packs.
function chunks(records: string[], limit: number) {
  const batches: string[][] = [];
  let current: string[] = [],
    size = 2;
  for (const item of records) {
    const length = bytes(item);
    if (length > limit) throw Error("单个模组超出导入限制，请使用模组库备份");
    if (current.length && size + length + 1 > limit) {
      batches.push(current);
      current = [];
      size = 2;
    }
    size += length + 1;
    current.push(item);
  }
  if (current.length) batches.push(current);
  return batches;
}
export function exportGroups(items: (Pack | CardPack)[]) {
  const lists: string[] = [],
    bodies: string[] = [];
  for (const item of items)
    (item.format === "nomad-diy/1" ? lists : bodies).push(JSON.stringify(item));
  const groups = [...chunks(bodies, bundleBytes), ...chunks(lists, 32768)];
  return groups.map((values, i) => ({
    name:
      groups.length > 1
        ? "nomad-diy-" + (i + 1) + "-of-" + groups.length + ".json"
        : "nomad-diy.json",
    text: values.length === 1 ? values[0] : "[" + values.join(",") + "]",
  }));
}
export function exportLibrary(data: WorkshopData): Part[] {
  // Only a private backup carries all dependencies. Do not include credentials,
  // old revisions, room payloads, temporary packs or unfinished drafts.
  const { packs, enabled, stars, presets, recent } = data;
  const manifest = { packs, enabled, stars, presets, recent };
  if (!packs.length && !presets.length) throw Error("模组库还是空的");
  const overhead = bytes(JSON.stringify(manifest)) + 256;
  if (overhead > bundleBytes / 2) throw Error("清单太大，请减少模组后重试");
  const groups = chunks(
    requirements(packs).map(({ pack }) => JSON.stringify(pack)),
    bundleBytes - overhead,
  );
  if (!groups.length) groups.push([]);
  if (groups.length > 32) throw Error("备份超过 32 卷，请先减少模组");
  const id = newId();
  return groups.map((values, index) => {
    const prefix = JSON.stringify({
      format: libraryFormat,
      id,
      index,
      count: groups.length,
      ...(index === 0 ? { manifest } : {}),
    });
    const text = prefix.slice(0, -1) + ',"bodies":[' + values.join(",") + "]}";
    if (bytes(text) > bundleBytes) throw Error("备份分卷超出限制");
    return {
      name:
        "个人工坊备份-" +
        id.slice(0, 8) +
        "-" +
        (index + 1) +
        "-共" +
        groups.length +
        "卷.json",
      text,
    };
  });
}

function names(raw: unknown, available: Set<string>): string[] {
  if (
    !Array.isArray(raw) ||
    raw.length > 32 ||
    raw.some((name) => !available.has(name)) ||
    new Set(raw).size !== raw.length
  )
    throw Error("备份引用了不存在或重复的模组");
  return raw;
}
function readPresets(raw: Preset[], available: Set<string>) {
  if (!Array.isArray(raw) || raw.length > 32) throw Error("备份预设数量不正确");
  const used = new Set<string>();
  return raw.map((p) => {
    if (
      !p ||
      typeof p.name !== "string" ||
      !p.name.trim() ||
      p.name.trim() !== p.name ||
      p.name.length > 24 ||
      used.has(p.name)
    )
      throw Error("备份中有无效或重名的预设");
    used.add(p.name);
    const item: Preset = { name: p.name, enabled: names(p.enabled, available) };
    for (const field of ["tags", "changes", "version"] as const) {
      const value = p[field];
      if (value === undefined) continue;
      if (
        typeof value !== "string" ||
        value.length > { tags: 64, changes: 300, version: 24 }[field] ||
        /[\p{Cc}\p{Cf}]/u.test(value)
      )
        throw Error("备份预设信息无效");
      item[field] = value;
    }
    return item;
  });
}
export function planLibrary(files: unknown[], saved: WorkshopData) {
  const { check: stable } = workshopSnapshot(saved);
  const volumes = [...files] as Volume[];
  if (
    !volumes.length ||
    volumes.length > 32 ||
    volumes.some(
      (v) =>
        !isLibraryFile(v) ||
        !Number.isInteger(v.index) ||
        !Array.isArray(v.bodies),
    )
  )
    throw Error("请只选择同一份工坊备份的全部分卷");
  volumes.sort((a, b) => a.index - b.index);
  const { id, manifest } = volumes[0];
  if (
    typeof id !== "string" ||
    !id ||
    volumes.some(
      (v, i) =>
        v.id !== id ||
        v.index !== i ||
        v.count !== volumes.length ||
        (i > 0 && v.manifest !== undefined),
    )
  )
    throw Error("备份分卷不齐、重复或混入了其他备份，请同时选择全部分卷");
  const groups = manifest?.packs;
  if (
    !manifest ||
    !Array.isArray(groups) ||
    groups.length > 32 ||
    groups.some(
      (p) =>
        !Array.isArray(p?.cards) ||
        p.cards.length > 1280 ||
        !p.cards.every((c:unknown) => typeof c === "string"),
    )
  )
    throw Error("备份模组清单无效");
  const required = new Set(packsOf(groups.flatMap((p) => p.cards)));
  const bodies = new Map<string, CardPack>();
  for (const volume of volumes)
    for (const raw of volume.bodies) {
      const body = readPack(raw),
        hash = packHash(body);
      if (!required.delete(hash)) throw Error("备份中有重复或不匹配的卡包");
      bodies.set(hash, body);
    }
  if (required.size) throw Error("备份缺少卡包 " + [...required].join("、"));
  const available = new Set(groups.map((p) => p.name));
  if (
    available.size !== groups.length ||
    groups.some((p) => typeof p.name !== "string" || p.name.trim() !== p.name)
  )
    throw Error("备份中有重复或无效的名称");
  const enabled = names(manifest.enabled, available),
    stars = names(manifest.stars, available),
    recent = names(manifest.recent, available);
  const presets = readPresets(manifest.presets, available);
  const replaced = saved.presets.filter((p) =>
    presets.some((q) => q.name === p.name),
  );
  const merged = saved.presets
    .filter((p) => !replaced.includes(p))
    .concat(presets);
  if (merged.length > 32) throw Error("恢复后预设将超过 32 个");
  for (const body of bodies.values()) usePack(body);
  const restored = groups.map(validatePack);
  for (const p of restored) {
    const old = saved.packs.find((q) => q.name === p.name);
    if (old && old.cards.join() !== p.cards.join())
      throw Error(
        "本机「" + p.name + "」内容不同。请先备份本机模组库，再处理同名模组",
      );
  }
  const others = saved.packs.filter((p) => !available.has(p.name));
  if (restored.length + others.length > 32)
    throw Error("恢复后模组将超过 32 组");
  const blockers = checkSelection(
    restored.filter((p) => enabled.includes(p.name)),
  ).blocked;
  if (blockers.length) throw Error(blockers.join("。"));
  const data: WorkshopData = {
    ...saved,
    packs: [...restored, ...others],
    presets: merged,
    enabled,
    stars: [...stars, ...saved.stars.filter((n) => !available.has(n))],
    recent,
  };
  const preview = [
    "备份中有 " +
      groups.length +
      " 组模组、" +
      stars.length +
      " 个收藏、" +
      presets.length +
      " 个预设",
    "建房默认改为 " + (enabled.join("、") || "不启用模组"),
    "同名模组恢复备份中的收藏状态，其他本机模组和收藏保留",
    replaced.length
      ? "将覆盖同名预设「" + replaced.map((p) => p.name).join("」「") + "」"
      : "",
  ]
    .filter(Boolean)
    .join("。");
  return {
    preview,
    commit: async () => {
      stable();
      return storePacks(
        bodies,
        () => {
          stable();
          return saveWorkshop(data, saved);
        },
        () => usedPacks(bodies),
      );
    },
  };
}
