import {
  BASIC,
  PATTERN_BY_ID,
  RESOURCE_NAMES,
  ROLE_BY_ID,
} from "../../../../packages/rules/src/data.ts";
import {
  attachedExpert,
  fanKeepsRoles,
  fanRoleLasting,
} from "../../../../packages/rules/src/fan/index.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";

type Seat = PlayerView["players"][number];

function roleOf(me: Seat, action: LegalAction) {
  const mode = action.command.mode;
  return mode?.startsWith("flow|") ? mode.split("|")[1] : me.selected;
}

// A declaration does not block roles. A converted quick action only identifies
// the pattern when its optionId is present. Never guess from the action label.
function exclusivePattern({ command }: LegalAction) {
  const id =
    command.type === "special"
      ? command.patternId
      : command.type === "ability" && command.action === "convert-special"
        ? command.optionId
        : undefined;
  const pattern = id && PATTERN_BY_ID[id];
  return pattern &&
    pattern.level === 2 &&
    pattern.effect !== "command-center" &&
    !fanKeepsRoles(pattern.id)
    ? pattern.name
    : null;
}

export function roleConflict(game: PlayerView, action: LegalAction) {
  if (game.decision || !game.actions.some((a) => a.id === action.id)) return "";
  const role = action.command.type === "role";
  if (!role && !exclusivePattern(action)) return "";
  const me = game.players.find((p) => p.id === game.me);
  if (!me) return "";
  const names = new Set<string>();
  for (const a of game.actions) {
    if (role) {
      const name = exclusivePattern(a);
      if (name) names.add(name);
    } else if (a.command.type === "role") {
      const id = roleOf(me, a);
      if (id && ROLE_BY_ID[id]) names.add(ROLE_BY_ID[id].name);
    }
  }
  if (!names.size) return "";
  const target =
    "「" +
    [...names][0] +
    "」" +
    (names.size > 1
      ? "等 " + names.size + (role ? " 个样式" : " 张角色牌")
      : "");
  return role ? "发动后本轮不能用" + target : "使用后本轮不能发动" + target;
}

// The first lasting card that can stand in for basics is the only one the
// rules offer. Its markers are optional, so do not assume a final balance.
function substitutes(me: Seat) {
  for (const effect of me.persistent) {
    const n =
      effect.roleId === "passenger"
        ? 2
        : fanRoleLasting(effect.roleId)?.paysBasics;
    if (n) return Math.min(n, effect.markers);
  }
  return 0;
}

function elysium(me: Seat, strategyFirst: boolean) {
  const { ore } = me.wallet;
  const markers = substitutes(me);
  const least = (left: number) => {
    const after = { ...me.wallet, ore: left };
    const min = Math.min(...BASIC.map((r) => after[r]));
    return BASIC.filter((r) => after[r] === min);
  };
  // Only preview the cost, not whether a destination will still be open.
  const cost = () =>
    ore + markers < 3
      ? markers
        ? `抵扣后仍差 ${3 - ore - markers} 源石`
        : `现有 ${ore} 源石，还差 ${3 - ore}`
      : `可用 ${3 - ore} 个标记补足源石`;
  if (strategyFirst) {
    const choices = least(ore);
    if (choices.includes("ore"))
      return (
        (choices.length > 1 ? "并列，选源石" : "源石") +
        ` ${ore}→${ore + 4}，够付 3`
      );
    if (ore < 3) return "补不到源石，" + cost();
    return (
      "先补" + choices.map((r) => RESOURCE_NAMES[r]).join("或") + "，源石够付"
    );
  }
  if (ore < 3) return cost();
  if (markers) return "可用标记抵扣，按实付后数量补给";
  const choices = least(ore - 3);
  if (choices.length > 1) return "付 3 后并列最少，可选一种补 4";
  return "付 3 后可补 4 " + RESOURCE_NAMES[choices[0]];
}

/** A short consequence of this particular order, not a promise that a
 * target, a die roll or a later optional payment will work out. */
export function roleOrderNote(game: PlayerView, action: LegalAction) {
  if (action.command.type !== "role") return "";
  const mode = action.command.mode?.split("|").at(-1);
  const first = mode === "strategy-tactic";
  if (!first && mode !== "tactic-strategy") return "";
  const me = game.players.find((p) => p.id === game.me);
  if (!me) return "";
  const { cash, ore, rock } = me.wallet;
  switch (roleOf(me, action)) {
    case "elysium":
      return elysium(me, first);
    case "texas":
      if (!first && cash < 3) return `现有 ${cash} 金券，还差 ${3 - cash}`;
      return first
        ? `先得 12，付 3 后余 ${cash + 9} 金券`
        : `先付 3 余 ${cash - 3} 金券，再得 12`;
    case "tinman": {
      const count = me.discard.filter((id) => {
        const owner = attachedExpert(id);
        return !owner || owner.id === me.oripathy?.entrepreneur;
      }).length;
      if (!count) return "没有可收回的弃牌，计谋不补金券";
      if (!first) return `回收 ${count} 张，最多先得 ${count * 5} 金券`;
      if (cash < 12) return `买第一颗还差 ${12 - cash} 金券`;
      return cash < 27
        ? `连买两颗还差 ${27 - cash} 金券`
        : "现有金券够连买两颗";
    }
    case "cannott":
      return first
        ? "先自选出售，基础资源单价 3 或 4"
        : "先强制出售，所选资源单价 2";
    case "liskarm":
    case "w": {
      const places = roleOf(me, action) === "w" ? 3 : 2;
      const cost = places + 1;
      if (!first && cash < cost) return `替换还差 ${cost - cash} 金券`;
      if (first && me.availableMarkers <= places)
        return `先放 ${places} 次，现有 ${me.availableMarkers} 个可用标记`;
      return first ? "先放置，留意替换所需的标记" : "替换后按剩余标记放置";
    }
    case "kaltsit":
      return first
        ? "升两级后，可触发新解锁的特效"
        : "只能先触发当前已解锁的特效";
    case "mlynar":
      return first
        ? "触发企业时还没拿到三种资源"
        : "先拿三种资源，可用于企业特效";
    case "closure":
      return first ? "先触发企业，供应区可能变化" : "可在触发企业前先保留设施";
    case "dorothy":
      return first ? "移除时本牌尚未留场" : "留场后移除，可视空位存标记";
    case "o-silence":
      return first ? "借用样式后再锁定城市所在区" : "先锁区，样式放置也受限";
    case "o-ceobe":
      return !first
        ? "先掷骰，再核对策略费用"
        : ore + substitutes(me) >= 1
          ? "可先付 1 源石，再掷骰"
          : "先发动策略还差 1 源石";
    case "o-flow-a":
      return first
        ? "新放的影响力赶不上这两次移动"
        : "新放的影响力也可选作移动起点";
    case "mountain":
      return cash < 2 ? `当前距计谋费用还差 ${2 - cash} 金券` : "";
    case "mudrock":
      return rock + substitutes(me) < 1 ? "当前还差 1 源岩，建设另付费" : "";
    default:
      return "";
  }
}
