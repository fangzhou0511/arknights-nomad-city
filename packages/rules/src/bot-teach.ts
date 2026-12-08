import { FACILITY_BY_ID, FACILITY_EFFECT_TEXT, PATTERN_BY_ID } from "./data.ts";
import { regionGain } from "./bot-plans.ts";
import type { LegalAction, PlayerView, Resource } from "./types.ts";

/**
 * One-line explanations for the beginner tier: why the seat made a choice,
 * in terms a new player can check on the board (points, tiers, regions,
 * resources). Only for choices a newcomer learns from; undefined otherwise.
 */
const RESOURCE_NAME: Record<Resource, string> = {
  rock: "源岩",
  ore: "源石",
  iron: "异铁",
  cash: "金券",
  prime: "至纯源石",
  score: "分",
};
const TIER_REASON: Record<string, string> = {
  red: "红区事件奖励最丰厚，还可能是至纯源石矿脉",
  yellow: "黄区的资源比绿区多",
  green: "先看看这里有什么资源",
};

function short(text: string, length = 24) {
  const first = text.replace(/^入场：/, "").split(/[。；]/)[0];
  return first.length > length ? `${first.slice(0, length)}…` : first;
}

export function explainChoice(
  view: PlayerView,
  action: LegalAction,
  kind: string,
): string | undefined {
  const command = action.command;
  const id = command.optionId ?? action.id;
  if (kind === "build") {
    const card = FACILITY_BY_ID[id.split("@")[0]];
    if (!card) return undefined;
    const effect = FACILITY_EFFECT_TEXT[card.effect];
    return `建设「${card.name}」：${card.points} 分${effect ? `，${short(effect)}` : ""}`;
  }
  if (command.type === "declare") {
    const pattern = PATTERN_BY_ID[command.patternId ?? ""];
    return pattern
      ? `宣告样式「${pattern.name}」：${pattern.score} 分，${short(pattern.description)}`
      : undefined;
  }
  const site = action.target;
  if (!site) return undefined;
  const node = view.board.nodes.find((n) => n.id === site);
  const region = [...view.board.nodes, ...view.board.roads].find(
    (s) => s.id === site,
  )?.region;
  const resource = view.sites[site]?.resource;
  const amount = view.sites[site]?.amount ?? 0;
  if (kind === "explore" && node)
    return `探索 ${site}：${TIER_REASON[node.tier]}`;
  if (kind === "place" || kind === "o:normal-place") {
    const gain = regionGain(view, region, 1);
    if (gain >= 3)
      return `在 ${site} 放影响力：多这一个就能领先 ${region} 区，终局得 ${gain} 分`;
    if (resource)
      return `在 ${site} 放影响力：采集时这里产出 ${amount} ${RESOURCE_NAME[resource]}`;
    return `在 ${site} 放影响力，为 ${region} 区的终局区域分做准备`;
  }
  if (kind === "city") {
    if (resource === "prime")
      return `城市开到 ${site}：停上至纯源石矿脉，每回合都能采集`;
    if (resource)
      return `城市开到 ${site}：就近采集 ${RESOURCE_NAME[resource]}，城市还算该区两个影响力`;
    return `城市开到 ${site}：顺路探索新的资源点`;
  }
  return undefined;
}
