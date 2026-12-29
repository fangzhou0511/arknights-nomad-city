import { ROLE_BY_ID } from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  PlayerView,
  Role,
} from "../../../../packages/rules/src/types.ts";
import { assetUrl } from "../resource-media.ts";
import { ROLE_SKILL_NAMES, type SkillKind } from "../role-skills.ts";
import type { CardDetail } from "./EnterprisePanel.tsx";
import "./role-skill-choices.css";

const SIDES = ["strategy", "tactic"] as const;
const SIDE = { strategy: "策略", tactic: "计谋" };
const ZONE = { stored: "盖牌", hand: "手牌", discard: "弃牌", field: "留场" };
type Zone = keyof typeof ZONE;
type Card = {
  zone: Zone;
  role: Role;
  actions: Partial<Record<SkillKind, LegalAction>>;
};
type Seat = PlayerView["players"][number];

/** Match the two private prompts by the original option ids. Never reconstruct
 * a choice from the player's hand or merge cards by artwork or name. */
export function roleSkillChoices(
  game: PlayerView,
  selected: LegalAction | null,
) {
  const d = game.decision;
  if (
    !d ||
    d.playerId !== game.me ||
    (d.kind !== "fan-use" && d.kind !== "fan-sermon-role") ||
    !d.options.length ||
    d.options.length !== game.actions.length
  )
    return null;
  const me = game.players.find((p) => p.id === game.me);
  if (!me) return null;
  const actions = new Map(game.actions.map((a) => [a.command.optionId, a]));
  const cards = new Map<string, Card>();
  let chosen: { card: Card; side: SkillKind } | undefined;
  for (const o of d.options) {
    const action = actions.get(o.id);
    if (!action || action.command.type !== "choose" || action.target)
      return null;
    // A mod containing extra answers (e.g. pass) keeps the full original list.
    const parts = o.id.split(":");
    const side = parts.pop();
    if (side !== "strategy" && side !== "tactic") return null;
    const key = parts.join(":");
    const zone = d.kind === "fan-use" ? "stored" : parts.shift();
    if (
      zone !== "stored" &&
      zone !== "hand" &&
      zone !== "discard" &&
      zone !== "field"
    )
      return null;
    const role = ROLE_BY_ID[parts.join(":")];
    if (!role?.image || o.image !== role.image) return null;
    const card: Card = cards.get(key) ?? { role, zone, actions: {} };
    if (card.actions[side]) return null;
    card.actions[side] = action;
    cards.set(key, card);
    if (selected?.id === action.id) chosen = { card, side };
  }
  return { cards: [...cards.values()], me, chosen };
}
type Choices = NonNullable<ReturnType<typeof roleSkillChoices>>;

/** Explanations only. Availability always comes from the legal action list. */
function unavailable(me: Seat, id: string, side: SkillKind) {
  if (side === "tactic") {
    if (me.disabledTactics?.includes(id)) return "本局已用";
    if (id === "fan-babel-hoederer") {
      if (me.persistent.some((e) => e.roleId === id)) return "已留场";
      if (me.wallet.cash < 10) return "缺金券";
      if (me.availableMarkers < 4) return "缺标记";
    }
    if (id === "fan-babel-amiya") return "无法建设";
    if (id === "fan-babel-wisadel") return "缺少城市";
  } else if (id === "fan-babel-theresa") return "无法移入";
  return "本次不可用";
}

export function RoleSkillChoices({
  choice,
  disabled,
  onSelect,
  onDetail,
}: {
  choice: Choices;
  disabled: boolean;
  onSelect: (a: LegalAction) => void;
  onDetail: (detail: CardDetail) => void;
}) {
  const { cards, me, chosen } = choice;
  return (
    <div className="role-skill-cards">
      {cards.map((card) => {
        const { role, zone, actions } = card;
        const detail = () =>
          onDetail({
            title: role.name,
            image: role.image,
            text: "策略：" + role.strategy + "\n计谋：" + role.tactic,
          });
        return (
          <div
            key={zone + ":" + role.id}
            className="role-skill-card"
            data-role={role.id}
            data-zone={zone}
            data-chosen={chosen?.card === card || undefined}
          >
            {/* An unwrapped image uses the reader's full-height zoom gesture.
                There is no single action to bind to the picture itself. */}
            <img
              src={assetUrl(role.image)}
              alt={role.name}
              draggable={false}
              role="button"
              aria-label={"查看" + role.name + "的牌面"}
              tabIndex={0}
              onClick={detail}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  detail();
                }
              }}
            />
            <b>
              <small>{ZONE[zone]}</small>
              {role.name}
            </b>
            {SIDES.map((side) => {
              const action = actions[side];
              const reason = action ? "" : unavailable(me, role.id, side);
              const picked = chosen?.card === card && chosen.side === side;
              return (
                <button
                  key={side}
                  type="button"
                  data-side={side}
                  data-place={action?.command.optionId}
                  className={picked ? "picked" : ""}
                  disabled={disabled || !action}
                  aria-label={[ZONE[zone], role.name, SIDE[side], reason]
                    .filter(Boolean)
                    .join(" · ")}
                  aria-pressed={picked}
                  onClick={() => action && onSelect(action)}
                >
                  {SIDE[side]}
                  {reason && <small>{reason}</small>}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export function RoleSkillSummary({ choice }: { choice: Choices }) {
  if (!choice.chosen) return <>点图看大图，点技能看效果</>;
  const {
    card: { zone, role },
    side,
  } = choice.chosen;
  const title = ROLE_SKILL_NAMES[role.id]?.[side === "strategy" ? 0 : 1];
  return (
    <>
      {ZONE[zone]} · {role.name}
      <small>
        {SIDE[side]}
        {title && " · " + title}
      </small>
    </>
  );
}
