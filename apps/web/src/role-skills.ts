import { ROLES } from "../../../packages/rules/src/data.ts";
import {
  FAN_ROLE_SKILLS,
  onFanChange,
} from "../../../packages/rules/src/fan/index.ts";
import type { PlayerView } from "../../../packages/rules/src/types.ts";
import { ROLE_TITLES } from "../../../packages/shared/role-titles.ts";

export type SkillKind = "strategy" | "tactic";
// Titles transcribed from the printed cards. Effects remain in the rules module.
export const ROLE_SKILL_NAMES: Record<string, [string, string]> =
  Object.fromEntries(
    Object.entries(ROLE_TITLES).map(([id, [, a, b]]) => [id, [a, b]]),
  );
onFanChange(() => Object.assign(ROLE_SKILL_NAMES, FAN_ROLE_SKILLS));

export type RoleActivation = {
  id: number;
  actor: string;
  roleId: string;
  kinds: SkillKind[];
};

/** Only public, committed use logs can reveal a role. Never infer it from a hand. */
export function roleActivationsForTransition(
  before: PlayerView,
  next: PlayerView,
): RoleActivation[] {
  if (before.me !== next.me || before.revision >= next.revision) return [];
  const modes: Record<string, SkillKind[]> = {
    策略: ["strategy"],
    计谋: ["tactic"],
    策略后计谋: ["strategy", "tactic"],
    计谋后策略: ["tactic", "strategy"],
  };
  return next.log.flatMap((event) => {
    if (
      event.seq <= (before.log.at(-1)?.seq ?? -1) ||
      !event.actor ||
      !next.players.some((player) => player.id === event.actor)
    )
      return [];
    const role = ROLES.find((role) =>
      event.text.startsWith(`使用 ${role.name} · `),
    );
    if (!role) return [];
    const kinds = modes[event.text.slice(`使用 ${role.name} · `.length)];
    return kinds
      ? [{ id: event.seq, actor: event.actor, roleId: role.id, kinds }]
      : [];
  });
}
