import { babelClosedReason } from "./phone-babel-hints.ts";
import { ROLE_BY_ID } from "../../../packages/rules/src/data.ts";
import type { PlayerView } from "../../../packages/rules/src/types.ts";
import {
  ROLE_MODE_TEXT,
  lastingHeld,
  lastingStatus,
  type LastingHeld,
} from "./role-status.ts";

/**
 * What a role card of yours is good for right now.
 * `ready` one side, `both` strategy and tactic in a row, `blocked` covered
 * but not usable yet, `lasting` staying in play, `spent` used this round.
 */
export type RoleState = {
  kind: "ready" | "both" | "blocked" | "lasting" | "spent";
  /** A few characters under the name. */
  note: string;
  /** The same in a sentence, where there is room. */
  why: string;
  /** What lies on a card staying in play. */
  held?: LastingHeld;
};

/**
 * Why a covered role cannot be used, read off the public table only. The
 * rules never refuse a covered role for want of resources: what stops it is
 * the turn, a pending choice, a block, or (some fan roles) its own condition.
 */
function whyNot(game: PlayerView, role: string): [note: string, why: string] {
  const seat = game.players.findIndex((p) => p.id === game.me);
  const me = game.players[seat];
  if (game.phase !== "actions")
    return game.phase === "harvest" || game.phase === "cleanup"
      ? ["行动已结束", "这回合的行动阶段已经结束，没用掉的角色会回到手牌。"]
      : ["行动时发动", "到行动阶段，轮到你时才能发动。"];
  if (seat !== game.active) {
    const turn = (i: number) =>
      (i - game.first + game.players.length) % game.players.length;
    return game.lap === 2 && turn(seat) < turn(game.active)
      ? ["行动已结束", "这回合你的两轮行动都已经过了。"]
      : ["没轮到你", "轮到你行动时才能发动。"];
  }
  if (game.decision)
    return game.decision.playerId === game.me
      ? ["先做完选择", "先做完眼前的选择，再发动角色。"]
      : ["等对方选完", "正在等别人做选择，选完才能继续。"];
  if (game.roleBlocked)
    return [
      "本轮不能发动",
      "这一轮用过的高级样式或企业家能力，让角色不能再发动。",
    ];
  if (me.selected === role && me.oripathy?.turnBlocked)
    return ["本轮不能发动", "这张角色牌刚刚盖放，这一轮还不能发动。"];
  if (!game.actions.length) return ["正在结算", "正在结算上一步，稍等再发动。"];
  if (me.disabledTactics?.includes(role))
    return ["计谋已停用", "计谋本局已停用，当前也没有可发动的策略。"];
  return ["查看条件", "当前没有可发动的技能，请查看牌面的发动条件。"];
}

/**
 * Your covered roles, shown before the hand, and the ones already used or
 * staying in play, shown after it.
 */
export function roleStates(game: PlayerView) {
  const me = game.players.find((p) => p.id === game.me)!;
  const states = new Map<string, RoleState>();
  const covered = [me.selected, ...(me.coveredFlows ?? [])].filter(
    (id): id is string => !!id && !!ROLE_BY_ID[id],
  );
  for (const id of covered) {
    const modes = game.actions
      .filter((a) => a.command.type === "role")
      .map((a) => a.command.mode!.split("|"))
      .filter((m) => (m.length > 1 ? m[1] : me.selected) === id)
      .map((m) => m.at(-1)!);
    const [note, why] = modes.length ? ["", ""] : whyNot(game, id);
    states.set(
      id,
      modes.some((m) => m.includes("-"))
        ? {
            kind: "both",
            note: "可双发动",
            why: "可双发动 · 策略与计谋可连续使用，顺序以技能选项为准。",
          }
        : modes.length
          ? {
              kind: "ready",
              note: "单发动",
              why:
                modes.includes("strategy") && modes.includes("tactic")
                  ? "单发动 · 策略和计谋只能选一个。"
                  : modes.includes("strategy")
                    ? "单发动 · 当前只能使用策略。"
                    : "单发动 · 当前只能使用计谋。",
            }
          : { kind: "blocked", note: "暂不可用", why: note + " · " + why },
    );
  }
  const before = [...states.keys()];
  for (const effect of me.persistent)
    if (ROLE_BY_ID[effect.roleId] && !states.has(effect.roleId))
      states.set(effect.roleId, {
        kind: "lasting",
        note: "持续留场",
        held: lastingHeld(effect, me.id),
        why: `持续留场 · ${lastingStatus(effect, !!game.oripathy?.pendingRulings, { owner: me.id, gavial: game.oripathy?.gavial })}`,
      });
  for (const { role, mode } of me.played ?? [])
    if (
      ROLE_BY_ID[role] &&
      !states.has(role) &&
      !me.hand.includes(role) &&
      me.discard.includes(role)
    )
      states.set(role, {
        kind: "spent",
        note: "已使用",
        why: `这回合已经用过了：${ROLE_MODE_TEXT[mode] ?? "技能"}。`,
      });
  return {
    states,
    before,
    after: [...states.keys()].filter((id) => !before.includes(id)),
  };
}

/** The sides of a usable covered role that are closed now, and why. */
export function closedSides(game: PlayerView, role: string, modes: string[]) {
  const me = game.players.find((p) => p.id === game.me)!;
  // Where one side can be chosen alone, a side missing there is closed.
  const single = modes.filter((mode) => !mode.includes("-"));
  return (["strategy", "tactic"] as const)
    .filter(
      (side) =>
        !(single.length ? single : modes).some((mode) => mode.includes(side)),
    )
    .map((side) => ({
      side,
      why:
        side === "tactic" && me.disabledTactics?.includes(role)
          ? "计谋已停用"
          : (babelClosedReason(game, role, side) ?? "查看发动条件"),
    }));
}
