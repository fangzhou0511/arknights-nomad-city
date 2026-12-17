import { ROLE_BY_ID } from "../../../packages/rules/src/data.ts";
import { fanRoleLasting } from "../../../packages/rules/src/fan/index.ts";
import type { Persistent } from "../../../packages/rules/src/types.ts";

/** How a role card was used, as the log says it. */
export const ROLE_MODE_TEXT: Record<string, string> = {
  strategy: "策略",
  tactic: "计谋",
  "strategy-tactic": "策略后计谋",
  "tactic-strategy": "计谋后策略",
};

/** One or two characters for the corner of a small card. */
export const ROLE_MODE_SHORT: Record<string, string> = {
  strategy: "策",
  tactic: "计",
  "strategy-tactic": "策+计",
  "tactic-strategy": "计+策",
};

/** The roles that hold player markers while they last, and how many at most. */
export const LASTING_MARKER_CAP: Record<string, number> = {
  dorothy: 4,
  passenger: 5,
  "o-lin": 2,
};

/**
 * What a lasting role is holding or doing now, in one line: its markers,
 * its stashed facilities, its partners, or how it works. `pending` is the
 * game's trial-rulings switch, under which 阿米娅 waits for a chosen turn.
 * `table` names the role's owner and the public 嘉维尔 token, so a role
 * kept in play without its skill does not claim a token it never placed.
 */
export function lastingStatus(
  effect: Persistent,
  pending = false,
  table?: { owner: string; gavial?: { owner: string } | null },
): string {
  const fan = fanRoleLasting(effect.roleId);
  if (fan) return fan.status(effect);
  const cap = LASTING_MARKER_CAP[effect.roleId];
  if (cap) return `标记 ${effect.markers} / ${cap}`;
  switch (effect.roleId) {
    case "closure":
      return `待建设施 ${effect.stash.length} 张`;
    case "o-swire":
      return `合作标记 ${effect.owners?.length ?? 0}`;
    case "o-amiya":
      return pending
        ? "可自选回合连续使用策略与计谋，用后弃置"
        : "下次角色生效时履行合作协议";
    case "o-muelsyse":
      return "每回合可额外盖放一张流形";
    case "o-jessica": {
      // A role can stay in play without ever starting a mortgage.
      const { cell } = effect;
      if (!cell) return "尚未抵押设施";
      if (cell === "instruction") return "抵押于指令卡上的设施";
      return /^(?:[0-9]|1[01])$/.test(cell)
        ? `抵押于城市 ${Number(cell) + 1}`
        : "抵押位置未知";
    }
    case "o-gavial":
      return table && table.gavial?.owner !== table.owner
        ? "尚未放置指示物"
        : "每次收尾可发动一次";
    case "mudrock":
      return "每次收尾可发动一次";
    default:
      return effect.sourceLabel ? "留场时未发动技能" : "每次收尾可发动一次";
  }
}

/**
 * The number worth seeing on a lasting role's tag in the sidebar, or null
 * when it holds nothing that counts down.
 */
export function lastingCount(effect: Persistent): number | null {
  const fan = fanRoleLasting(effect.roleId);
  if (fan) return fan.cap ? effect.markers : null;
  if (LASTING_MARKER_CAP[effect.roleId]) return effect.markers;
  if (effect.roleId === "closure") return effect.stash.length;
  if (effect.roleId === "o-swire") return effect.owners?.length ?? 0;
  return null;
}

export function roleName(id: string) {
  return ROLE_BY_ID[id]?.name ?? id;
}
