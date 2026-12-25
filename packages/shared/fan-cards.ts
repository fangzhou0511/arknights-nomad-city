/**
 * Fan-made cards a host may add to a table (local branch only).
 * The choice is saved with the room; cards whose rules exist join the pools
 * when the game starts (see packages/rules/src/fan).
 */
import { FAN_MODULES, fanReady } from "../rules/src/fan/index.ts";
import { replaceable } from "../rules/src/mods/originals.ts";
import { loadedPack, packImage, packOf } from "../rules/src/mods/register.ts";

export type FanCategory =
  "company" | "entrepreneur" | "role" | "facility" | "pattern" | "scenario";
export const FAN_CATEGORIES: { id: FanCategory; name: string; unit: string }[] =
  [
    { id: "entrepreneur", name: "企业家", unit: "位" },
    { id: "company", name: "合作企业", unit: "家" },
    { id: "role", name: "角色", unit: "张" },
    { id: "facility", name: "设施", unit: "种" },
    { id: "pattern", name: "城市样式", unit: "张" },
    { id: "scenario", name: "剧本", unit: "个" },
  ];
export type FanCard = {
  id: string;
  category: FanCategory;
  name: string;
  /** What the entry brings to the table when it is more than one card. */
  note?: string;
  /** Expansion the card needs when its category alone does not decide it. */
  needs?: "expansion" | "oripathy" | "expert" | null;
  /** The official card this one takes the place of. */
  replaces?: string;
  /** The pack it came in, when it was not written in code. */
  pack?: { hash: string; name: string; author?: string };
  /** Pictures under /assets/fan, the cover first. */
  images: { file: string; caption: string }[];
};
const role = (file: string, name: string): FanCard => ({
  id: `role-${file}`,
  category: "role",
  name,
  images: [{ file, caption: name }],
});
const pattern = (file: string, name: string, note?: string): FanCard => ({
  id: `pattern-${file}`,
  category: "pattern",
  name,
  ...(note ? { note } : {}),
  images: [{ file, caption: name }],
});
export const FAN_CARDS: FanCard[] = [
  {
    id: "entrepreneur-caster-agent",
    category: "entrepreneur",
    name: "开斯特公爵代理人",
    note: "抉择牌 4 张 · 灰礼帽角色牌 3 张",
    images: [
      { file: "405", caption: "开斯特公爵代理人" },
      { file: "410", caption: "第一回合 A · 锅匠" },
      { file: "524", caption: "第一回合 B · 裁缝" },
      { file: "409", caption: "第三回合 A · 士兵" },
      { file: "523", caption: "第三回合 B · 水手" },
      { file: "408", caption: "第五回合 A · 老总" },
      { file: "522", caption: "第五回合 B · 乞丐" },
      { file: "407", caption: "第七回合 A · 邦德" },
      { file: "521", caption: "第七回合 B · 博士" },
      { file: "404", caption: "灰礼帽之一" },
      { file: "403", caption: "灰礼帽之二" },
      { file: "402", caption: "灰礼帽之三" },
    ],
  },
  {
    id: "entrepreneur-mizuki",
    category: "entrepreneur",
    name: "水月，伊祖米克，人之光辉",
    note: "抉择牌 4 张",
    images: [
      { file: "504", caption: "水月，伊祖米克，人之光辉" },
      { file: "503", caption: "第一回合 A · “犹疑”" },
      { file: "540", caption: "第一回合 B · 深蓝之籽" },
      { file: "502", caption: "第三回合 A · “观望”" },
      { file: "539", caption: "第三回合 B · 深蓝之心" },
      { file: "501", caption: "第五回合 A · “决心”" },
      { file: "538", caption: "第五回合 B · 深蓝之树" },
      { file: "500", caption: "第七回合 A · 人之光辉" },
      { file: "537", caption: "第七回合 B · 如星空般湛蓝" },
    ],
  },
  {
    id: "company-babel",
    category: "company",
    name: "巴别塔",
    needs: "expansion",
    note: "附带两组专属干员和阿米娅的三张「未来」。",
    images: [
      { file: "103", caption: "巴别塔" },
      { file: "155", caption: "逻各斯" },
      { file: "154-2", caption: "阿米娅" },
      { file: "152", caption: "特蕾西娅" },
      { file: "153", caption: "维什戴尔" },
      { file: "156", caption: "伊内丝" },
      { file: "157", caption: "阿斯卡纶" },
      { file: "154-7", caption: "恶灵" },
      { file: "158", caption: "赫德雷" },
      { file: "137", caption: "未来·建设" },
      { file: "138", caption: "未来·影响力" },
      { file: "139", caption: "未来·企业合作" },
    ],
  },
  role("191", "温米"),
  role("193", "空弦"),
  role("217", "魔王"),
  role("221", "海蒂"),
  role("224", "圣约送葬人"),
  role("225", "但书"),
  role("229", "伺夜"),
  role("236", "霍尔海雅"),
  role("237", "阿米娅·医疗"),
  role("238", "阿米娅·术士"),
  role("335", "菲亚梅塔"),
  {
    id: "facility-office-tower",
    category: "facility",
    name: "高档写字楼",
    note: "3 张 · 蓝、黄、红各 1",
    needs: "expansion",
    images: [
      { file: "107-1", caption: "高档写字楼 · 蓝" },
      { file: "107-2", caption: "高档写字楼 · 黄" },
      { file: "107-3", caption: "高档写字楼 · 红" },
    ],
  },
  {
    id: "facility-black-market",
    category: "facility",
    name: "“非法”黑市",
    note: "2 张 · 红",
    images: [{ file: "107-4", caption: "“非法”黑市" }],
  },
  {
    id: "facility-city-cannon",
    category: "facility",
    name: "城防炮",
    note: "2 张 · 黄",
    images: [{ file: "107-6", caption: "城防炮" }],
  },
  {
    id: "facility-command-annex",
    category: "facility",
    name: "附属指挥塔",
    note: "1 张 · 彩色，唯一",
    images: [{ file: "107-8", caption: "附属指挥塔" }],
  },
  {
    id: "facility-artificial-beach",
    category: "facility",
    name: "人工海滩",
    note: "1 张 · 蓝",
    images: [{ file: "316", caption: "人工海滩" }],
  },
  {
    id: "facility-trade-street",
    category: "facility",
    name: "商贸大街",
    note: "1 张 · 蓝",
    images: [{ file: "318", caption: "商贸大街" }],
  },
  pattern("086-1", "大型采集平台"),
  pattern("325", "小型采集平台"),
  pattern("086-4", "城建开拓区（同人）", "与官方版并存"),
  pattern("085-5", "产业投资区划"),
  pattern("085-6", "拓荒保障机构"),
  pattern("085-2", "改良动力燃烧室", "没有特殊行动"),
  {
    id: "entrepreneur-emma",
    category: "entrepreneur",
    name: "艾玛·霍普金斯",
    note: "抉择牌 4 张 · 企业合作标记",
    images: [
      { file: "330", caption: "艾玛·霍普金斯" },
      { file: "329", caption: "第一回合 A · 深化合作" },
      { file: "508", caption: "第一回合 B · 互利共赢" },
      { file: "328", caption: "第三回合 A · 源岩电铲" },
      { file: "507", caption: "第三回合 B · 异铁制备" },
      { file: "327", caption: "第五回合 A · 源石科技" },
      { file: "506", caption: "第五回合 B · 联盟革新" },
      { file: "326", caption: "第七回合 A · 珠璧联合" },
      { file: "505", caption: "第七回合 B · 产业集群" },
      { file: "321", caption: "企业合作标记" },
    ],
  },
  {
    id: "entrepreneur-ivan",
    category: "entrepreneur",
    name: "伊万杰利斯塔十一世",
    note: "抉择牌 4 张 · 13 个启示",
    images: [
      { file: "499", caption: "伊万杰利斯塔十一世" },
      { file: "498", caption: "第一回合 A · 真实" },
      { file: "536", caption: "第一回合 B · 历法" },
      { file: "497", caption: "第三回合 A · 言语" },
      { file: "535", caption: "第三回合 B · 价值" },
      { file: "496", caption: "第五回合 A · 规则" },
      { file: "534", caption: "第五回合 B · 意义" },
      { file: "495", caption: "第七回合 A · 尊严" },
      { file: "533", caption: "第七回合 B · 在光明中行" },
    ],
  },
];
export const fanImage = (file: string) =>
  file.startsWith("/") ? file : `/assets/fan/${file}.webp`;

export { fanReady };

/** Lists the cards of every loaded pack after the ones written in code. */
export function syncPackCards() {
  const known = new Set(FAN_CARDS.map((card) => card.id));
  for (const module of FAN_MODULES) {
    const hash = packOf(module.id);
    if (!hash || known.has(module.id)) continue;
    const pack = loadedPack(hash)!;
    const def = pack.cards.find((v) => module.id === `mod-${hash}-${v.id}`)!;
    const picture = (file: string, caption: string) => ({
      file: packImage(hash, file),
      caption,
    });
    const { expert, scenario } = def;
    const images = [
      ...(def.image ? [picture(def.image, def.name)] : []),
      ...(def.company ? [picture(def.company.image, def.company.name)] : []),
      ...(expert
        ? [
            picture(expert.image, expert.name),
            ...expert.dilemmas.flatMap((d, i) => [
              picture(d.image, `第 ${i * 2 + 1} 回合 A`),
              ...(d.back ? [picture(d.back, `第 ${i * 2 + 1} 回合 B`)] : []),
            ]),
          ]
        : []),
      ...[
        ...(def.roles ?? []),
        ...(def.facilities ?? []),
        ...(def.patterns ?? []),
      ].map((v) => picture(v.image, v.name)),
      ...[
        ...(scenario?.events?.cards ?? []),
        ...(scenario?.awards?.cards ?? []),
      ].flatMap((v) => (v.image ? [picture(v.image, v.name)] : [])),
    ];
    if (!images.length)
      images.push({ file: "/assets/board-4.webp", caption: def.name });
    const original = def.replaces && replaceable(def.kind, def.replaces);
    FAN_CARDS.push({
      id: module.id,
      category: def.kind,
      name: def.name,
      ...(def.note ? { note: def.note } : {}),
      ...(original ? { needs: original.needs, replaces: original.name } : {}),
      ...(scenario?.awards ? { needs: "oripathy" as const } : {}),
      images,
      pack: {
        hash,
        name: pack.name,
        ...(pack.author ? { author: pack.author } : {}),
      },
    });
  }
}
type Need = NonNullable<FanCard["needs"]> | null;
/** What has to be switched on for this card to come into play. */
function needs(card: FanCard): Need {
  if (card.needs !== undefined) return card.needs;
  if (card.category === "entrepreneur") return "expert";
  if (card.category === "role" || card.category === "pattern")
    return "expansion";
  return null;
}
type Mode = { expansion: boolean; oripathy: boolean; expert: boolean };
/** The table's expansions with everything the chosen cards need switched on. */
export function fanMode(ids: readonly string[], mode: Mode): Mode {
  const wanted = FAN_CARDS.filter(
    (c) => ids.includes(c.id) && fanReady(c.id),
  ).map(needs);
  const expert = wanted.includes("expert");
  const oripathy = mode.oripathy || expert || wanted.includes("oripathy");
  return {
    expansion: mode.expansion || oripathy || wanted.includes("expansion"),
    oripathy,
    expert: mode.expert || expert,
  };
}
/** The chosen cards that can still be used with these expansions. */
export function fanAllowed(ids: readonly string[], mode: Mode): string[] {
  return FAN_CARDS.filter((card) => {
    const need = needs(card);
    return (
      fanReady(card.id) &&
      ids.includes(card.id) &&
      (need === null ||
        (need === "expert"
          ? mode.oripathy && mode.expert
          : need === "oripathy"
            ? mode.oripathy
            : mode.expansion))
    );
  }).map((card) => card.id);
}

/**
 * Registered ids only, once each and in catalogue order; anything else is
 * dropped. Of several scenarios the one picked last stays.
 */
export function fanSelection(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const wanted = new Set(value);
  const scripts = value.filter((id) => chosenScenario([id]));
  for (const id of scripts) if (id !== scripts.at(-1)) wanted.delete(id);
  return FAN_CARDS.filter(
    (card) => wanted.has(card.id) && fanReady(card.id),
  ).map((card) => card.id);
}
/** The scenario among the chosen cards, if one is. */
export const chosenScenario = (ids: readonly string[] | undefined) =>
  FAN_CARDS.find((c) => c.category === "scenario" && ids?.includes(c.id));
/** The chosen cards by category, as "角色 3 张", leaving out empty categories. */
export function fanCounts(ids: readonly string[]): string[] {
  return FAN_CATEGORIES.flatMap(({ id, name, unit }) => {
    const count = FAN_CARDS.filter(
      (card) => card.category === id && ids.includes(card.id),
    ).length;
    return count ? [`${name} ${count} ${unit}`] : [];
  });
}
