import { ROLES } from "../../../packages/rules/src/data.ts";
import { FAN_ROLE_SKILLS } from "../../../packages/rules/src/fan/index.ts";
import type { PlayerView } from "../../../packages/rules/src/types.ts";

export type SkillKind = "strategy" | "tactic";
// Titles transcribed from the printed cards. Effects remain in the rules module.
export const ROLE_SKILL_NAMES: Record<string, [string, string]> = {
  ...FAN_ROLE_SKILLS,
  liskarm: ["安保协议", "控制阵地"],
  elysium: ["后勤调遣", "导航通讯"],
  texas: ["特别递送", "叙拉古人"],
  cannott: ["秘密渠道", "征收物资"],
  tinman: ["建立威信", "人员召集"],
  mountain: ["开辟航路", "商业网络"],
  mlynar: ["公事公办", "游说赞助"],
  w: ["伺机出动", "致命攻势"],
  kaltsit: ["派遣特使", "掌控全局"],
  closure: ["采购协议", "工程订单"],
  dorothy: ["拓荒人脉", "为了大家…"],
  silverash: ["商业手腕", "制衡战略"],
  mudrock: ["源岩-D.I.Y", "泥岩小队"],
  passenger: ["沁礁黑市", "隐蔽仓库"],
  eunectes: ["我寻思能行", "“暴躁铁皮”"],
  "o-amiya": ["调用凭证", "合作协议"],
  "o-silence": ["技术顾问", "锁定协议"],
  "o-ceobe": ["可靠伙伴", "我都想要"],
  "o-swire": ["分散投资", "和气生财"],
  "o-hellagur": ["诡道兵法", "运筹帷幄"],
  "o-gavial": ["丛林之魂", "撼地巨斧"],
  "o-lin": ["特殊渠道", "劫富济贫"],
  "o-jessica": ["仗义之举", "不义之财"],
  "o-muelsyse": ["生机勃发", "流形技艺"],
  "o-flow-a": ["分流", "汇聚"],
  "o-flow-b": ["洞悉", "沟通"],
  "o-flow-c": ["滋养", "交流"],
};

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
