import type {
  InfluencePlacement,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";

/** Both main-action previews and resumed placement effects use server options. */
export function placementOptions(game: PlayerView): InfluencePlacement[] {
  if (game.decision?.kind === "place")
    return game.actions.flatMap((action) =>
      action.target && action.command.optionId
        ? [
            {
              target: action.target,
              optionId: action.command.optionId,
              label: action.label,
            },
          ]
        : [],
    );
  return game.influencePlacements ?? [];
}

/**
 * Confirms a placement on one site. Free slots on a site are interchangeable,
 * so the player picks only the site and its first free slot is used.
 */
export function PlacementPreview({
  game,
  selected,
  disabled,
  onCancel,
  onCommit,
}: {
  game: PlayerView;
  selected: InfluencePlacement;
  disabled: boolean;
  onCancel: () => void;
  onCommit: () => void;
}) {
  const me = game.players.find((p) => p.id === game.me)!;
  const paul = me.oripathy?.entrepreneur === "paul" ? me.oripathy : null;
  const gang = paul ? 4 - paul.gangSlots.length : 0;
  const ordinary = paul?.dilemmas.some((d) => d.round === 3)
    ? 0
    : me.availableMarkers;
  const special = game.placing;
  const markerCost = special
    ? special.length > 1
      ? `使用 1 枚标记 · ${special.map((v) => `${v.label} ${v.left}`).join(" / ")}，落子时选择`
      : `使用 1 枚${special[0].label} · 储备 ${special[0].left} → ${special[0].left - 1}`
    : gang > 0
      ? ordinary > 0
        ? `使用 1 枚标记 · 普通 ${ordinary} / 帮派 ${gang}，落子时选择`
        : `使用 1 枚帮派标记 · 储备 ${gang} → ${gang - 1}`
      : `使用 1 枚影响力标记 · 储备 ${ordinary} → ${ordinary - 1}`;
  return (
    <section className="placement-panel" aria-label="影响力放置确认">
      <header>
        <small>
          {game.decision?.kind === "place"
            ? game.decision.title
            : "主要行动 · 部署"}
        </small>
        <h3>
          放置影响力 <span>{selected.target}</span>
        </h3>
      </header>
      <p>{markerCost}</p>
      <div className="placement-controls">
        <button
          className="secondary-button"
          disabled={disabled}
          onClick={onCancel}
        >
          取消放置
        </button>
        <button
          className="primary-button"
          disabled={disabled}
          onClick={onCommit}
        >
          确认放置 →
        </button>
      </div>
      <small className="placement-hint">可点击其他高亮位置改选</small>
    </section>
  );
}
