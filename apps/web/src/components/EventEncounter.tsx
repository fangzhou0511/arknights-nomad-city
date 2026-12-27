import { assetUrl } from "../resource-media.ts";
import { EVENTS } from "../../../../packages/rules/src/data.ts";
import { eventSummary, eventMotive } from "../event-stories.ts";
import { scriptOf } from "../../../../packages/rules/src/fan/script.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import type { CardDetail } from "./ActionComposer.tsx";
import { EnterpriseRuleText } from "./EnterpriseRuleText.tsx";

/** The original event card and its server-authorized outcomes form one encounter. */
export function EventEncounter({
  game,
  hint,
  selected,
  disabled,
  onSelect,
  onCommit,
  onDetail,
}: {
  game: PlayerView;
  hint?: string;
  selected: LegalAction | null;
  disabled: boolean;
  onSelect: (choice: LegalAction | null) => void;
  onCommit: () => void;
  onDetail: (detail: CardDetail) => void;
}) {
  const decision = game.decision!;
  const art = decision.options.find((option) => option.image)?.image;
  const title = decision.title.replace(/ · 选择事件结果$/, "");
  const own = scriptOf(game)?.events?.cards.find((v) => v.name === title);
  const event = own ? undefined : EVENTS.find((card) => card.name === title);
  const tier =
    own?.tier ??
    event?.tier ??
    (art?.includes("cards-154/")
      ? "green"
      : art?.includes("cards-156/")
        ? "red"
        : "yellow");
  const choices = game.actions.filter(
    (action) => action.command.type === "choose",
  );
  const choice = choices.find((action) => action.id === selected?.id);
  return (
    <section
      className="event-encounter"
      data-tier={tier}
      aria-label={`${title}事件卡与结果`}
    >
      {art && (
        <div className="event-original">
          <button
            className="event-art"
            aria-label="查看事件完整牌面"
            onClick={() =>
              onDetail({
                title: decision.title,
                image: art,
                text: decision.options.map((option) => option.label).join("\n"),
              })
            }
          >
            <img src={assetUrl(art)} alt={title} draggable={false} />
            <span className="event-magnify" aria-hidden="true">
              放大原卡 ↗
            </span>
          </button>
          <span className="event-caption">
            <span>
              ◇ {tier === "green" ? "绿色" : tier === "red" ? "红色" : "黄色"}
              探索点
            </span>
            <small>EXPLORATION</small>
          </span>
        </div>
      )}
      <div className="event-choice-panel">
        <div className="event-copy">
          <h3 className="event-card-title">
            {event && (
              <img
                alt=""
                src={assetUrl(
                  "/assets/table-resource-" + event.resource + ".webp",
                )}
              />
            )}
            {title}
          </h3>
          {event && <p className="event-story">{eventSummary(event)}</p>}
          {hint && <p className="coach-message">{hint}</p>}
          <h4>你的选择</h4>
          <div
            className="action-list event-options"
            role="group"
            aria-label="事件结果选项"
          >
            {choices.map((action, i) => (
              <button
                key={action.id}
                className={`action-button event-option ${choice?.id === action.id ? "picked" : ""}`}
                aria-label={action.label}
                aria-pressed={choice?.id === action.id}
                disabled={disabled}
                onClick={() => onSelect(action)}
              >
                <span className="event-option-number" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="event-option-text">
                  {event && <strong>{eventMotive(event, action.label)}</strong>}
                  <span>
                    <EnterpriseRuleText text={action.label} />
                  </span>
                </span>
                <span className="event-option-mark" aria-hidden="true">
                  {choice?.id === action.id ? "✓" : ""}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="event-resolution">
          <p className="event-choice-note" aria-live="polite">
            <span>{choice ? "已选 · 等你确认" : "你的选择"}</span>
            <strong>{choice?.label ?? "点选一个结果，再确认结算"}</strong>
          </p>
          <div className="event-confirm-buttons">
            <button
              className="secondary-button"
              disabled={!choice || disabled}
              onClick={() => onSelect(null)}
            >
              取消选择
            </button>
            <button
              className="primary-button"
              disabled={!choice || disabled}
              onClick={onCommit}
            >
              确认选择 →
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
