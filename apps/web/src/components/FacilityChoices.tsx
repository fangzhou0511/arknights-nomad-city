import { assetUrl } from "../resource-media.ts";
import {
  FACILITY_BY_ID,
  facilityText,
} from "../../../../packages/rules/src/data.ts";
import type {
  Built,
  LegalAction,
} from "../../../../packages/rules/src/types.ts";
import { uniqueConflict } from "../../../../packages/rules/src/unique.ts";
import type { CardDetail } from "./ActionComposer.tsx";

/** Choices that pick a facility out of the public supply, one card each. */
export const FACILITY_CHOICE_KINDS = ["o:market-bottom", "market-remove"];

const COLOR_NAMES: Record<string, string> = {
  red: "红",
  blue: "蓝",
  yellow: "黄",
};

const cardOf = (action: LegalAction) => {
  const id = action.command.optionId ?? "";
  return id.includes("@") ? FACILITY_BY_ID[id.split("@")[0]] : undefined;
};

/**
 * Facilities offered as the cards themselves rather than their names. Copies
 * of one facility are interchangeable here, so they share a tile marked with
 * how many there are; options that are not cards (such as finishing) follow.
 */
export function FacilityChoices({
  actions,
  built,
  selected,
  disabled,
  onSelect,
  onDetail,
}: {
  actions: LegalAction[];
  /** Your city, to mark uniques you could not build anyway. */
  built?: Record<string, Built>;
  selected: LegalAction | null;
  disabled: boolean;
  onSelect: (a: LegalAction | null) => void;
  onDetail: (d: CardDetail) => void;
}) {
  const groups = new Map<string, LegalAction[]>();
  for (const action of actions) {
    const card = cardOf(action);
    if (card) groups.set(card.id, [...(groups.get(card.id) ?? []), action]);
  }
  const others = actions.filter((a) => !cardOf(a));
  // Some facilities share a name across colours: then the colour leads.
  const cards = [...groups.keys()].map((id) => FACILITY_BY_ID[id]);
  const named = (card: (typeof cards)[number]) =>
    COLOR_NAMES[card.color] &&
    cards.filter((v) => v.name === card.name).length > 1
      ? `${COLOR_NAMES[card.color]}色${card.name}`
      : card.name;
  return (
    <div className="facility-choices">
      <div className="build-cards facility-choice-cards">
        {[...groups].map(([cardId, copies]) => {
          const card = FACILITY_BY_ID[cardId];
          const picked = copies.find((a) => a.id === selected?.id);
          const name = named(card);
          const blocked = built && uniqueConflict(built, cardId);
          return (
            <div
              className={`build-card facility-choice ${blocked ? "unique-blocked" : ""}`}
              key={cardId}
              data-copies={copies.length}
            >
              <button
                className={picked ? "picked" : ""}
                aria-label={`选择设施 ${name}${copies.length > 1 ? `（供应中有 ${copies.length} 张）` : ""}${blocked ? "，你已建同名唯一设施，无法建设" : ""}`}
                aria-pressed={!!picked}
                disabled={disabled}
                onClick={() => onSelect(picked ?? copies[0])}
              >
                <img src={assetUrl(card.image)} alt="" />
                <strong>
                  {name}
                  {copies.length > 1 && (
                    <em className="facility-copies">×{copies.length}</em>
                  )}
                </strong>
                {blocked && (
                  <small className="unique-blocked-tag">
                    唯一 · 你已建{FACILITY_BY_ID[blocked].name}，无法建设
                  </small>
                )}
                {picked && (
                  <span className="facility-picked" aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>
              <button
                className="subtle-button"
                aria-label={`查看${card.name}的牌面`}
                onClick={() =>
                  onDetail({
                    title: card.name,
                    image: card.image,
                    text: facilityText(card.id),
                  })
                }
              >
                牌面 ↗
              </button>
            </div>
          );
        })}
      </div>
      {others.length > 0 && (
        <div className="facility-choice-others">
          {others.map((a) => (
            <button
              key={a.id}
              className={`action-button ${selected?.id === a.id ? "picked" : ""}`}
              aria-pressed={selected?.id === a.id}
              disabled={disabled}
              onClick={() => onSelect(a)}
            >
              <span>{a.label}</span>
              <span aria-hidden="true">
                {selected?.id === a.id ? "✓" : "›"}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
