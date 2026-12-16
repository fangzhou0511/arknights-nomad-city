/**
 * Fan-made cards a host may add to a table (local branch only).
 * The choice is saved with the room; cards whose rules exist join the pools
 * when the game starts (see packages/rules/src/fan).
 */
import { fanReady } from "../rules/src/fan/index.ts";

export type FanCategory = "entrepreneur" | "role" | "facility" | "pattern";
export const FAN_CATEGORIES: { id: FanCategory; name: string; unit: string }[] =
  [
    { id: "entrepreneur", name: "企业家", unit: "位" },
    { id: "role", name: "角色", unit: "张" },
    { id: "facility", name: "设施", unit: "种" },
    { id: "pattern", name: "城市样式", unit: "张" },
  ];
export type FanCard = {
  id: string;
  category: FanCategory;
  name: string;
  /** What the entry brings to the table when it is more than one card. */
  note?: string;
  /** Expansion the card needs when its category alone does not decide it. */
  needs?: "expansion";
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
];
export const fanImage = (file: string) => `/assets/fan/${file}.webp`;

export { fanReady };

/** What has to be switched on for this card to come into play. */
function needs(card: FanCard): "expansion" | "expert" | null {
  if (card.category === "entrepreneur") return "expert";
  if (card.category === "role" || card.category === "pattern")
    return "expansion";
  return card.needs ?? null;
}
type Mode = { expansion: boolean; oripathy: boolean; expert: boolean };
/** The table's expansions with everything the chosen cards need switched on. */
export function fanMode(ids: readonly string[], mode: Mode): Mode {
  const wanted = FAN_CARDS.filter(
    (c) => ids.includes(c.id) && fanReady(c.id),
  ).map(needs);
  const expert = wanted.includes("expert");
  const oripathy = mode.oripathy || expert;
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
        (need === "expert" ? mode.oripathy && mode.expert : mode.expansion))
    );
  }).map((card) => card.id);
}

/** Registered ids only, once each and in catalogue order; anything else is dropped. */
export function fanSelection(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const wanted = new Set(value);
  return FAN_CARDS.filter(
    (card) => wanted.has(card.id) && fanReady(card.id),
  ).map((card) => card.id);
}
/** The chosen cards by category, as "角色 3 张", leaving out empty categories. */
export function fanCounts(ids: readonly string[]): string[] {
  return FAN_CATEGORIES.flatMap(({ id, name, unit }) => {
    const count = FAN_CARDS.filter(
      (card) => card.category === id && ids.includes(card.id),
    ).length;
    return count ? [`${name} ${count} ${unit}`] : [];
  });
}
