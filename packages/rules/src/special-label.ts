import { PATTERN_BY_ID } from "./data.ts";
import { fanSpecialText } from "./fan/index.ts";
import type { Player } from "./types.ts";

/**
 * What a pattern's special action will do this time, worked out from the
 * player's markers on it: 军工化区域 places one influence per marker (up to
 * three), 拓荒者据点 moves one per marker, and an advanced pattern says how
 * many uses are left.
 */
export function specialEffectText(
  p: Player,
  patternId: string,
  /** The reading 动员配套体系 had in games recorded before it was corrected. */
  mobilizePlaces = false,
): string {
  const pattern = PATTERN_BY_ID[patternId];
  const markers = p.claims.filter((c) => c.patternId === patternId).length;
  const effect = (() => {
    switch (pattern.effect) {
      case "military": {
        const n = Math.min(3, markers);
        return `放置 ${n} 个影响力${n < 3 ? `（再宣告一次可放 ${n + 1} 个）` : "（已达上限 3）"}`;
      }
      case "outpost":
        return `城市资源点放置 2 个影响力，再移动 ${markers} 个影响力`;
      case "mobilize":
        return mobilizePlaces ? "放置 1 个影响力" : "替换 1 个影响力";
      case "composite":
        return "付 1 源石和合计 3 个源岩或异铁，免费移城并在经过的航道放 1 枚影响力";
      case "city-expansion":
        return "失去 1 分，从牌堆选一张设施付费建造";
      case "commercial":
        return "获得 4 金券或 1 个基础资源，再执行一次普通主要行动";
      case "enterprise-park":
        return "同一家企业提升两级";
      case "industrial-core":
        return "付 6 金券，额外两次主要行动，可用特殊行动，本轮禁用角色";
      case "efficient":
        return "付 3 源石，连续两次免费移城";
      case "command-center":
        return "额外一次普通主要行动，本轮策略与计谋可连用";
      case "security":
        return "执行两次替换/放置/移除行动";
      case "o-offices":
        return "同一家企业提升两次并触发特效";
      default:
        return fanSpecialText(patternId, markers) ?? pattern.description;
    }
  })();
  if (pattern.level !== 2) return effect;
  const left = p.claims
    .filter((c) => c.patternId === patternId && c.uses > 0)
    .reduce((n, c) => n + c.uses, 0);
  return `${effect} · 剩 ${left} 次`;
}

export function specialLabel(
  p: Player,
  patternId: string,
  mobilizePlaces = false,
): string {
  return `特殊行动 · ${PATTERN_BY_ID[patternId].name} · ${specialEffectText(p, patternId, mobilizePlaces)}`;
}
