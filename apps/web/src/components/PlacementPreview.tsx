import type {
  InfluencePlacement,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { ownMap, regionName } from "../board-layout.ts";
import { deploymentOutlook } from "./deployment-outlook.ts";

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

function DeploymentEstimate({
  game,
  selected,
}: {
  game: PlayerView;
  selected: InfluencePlacement;
}) {
  const result = deploymentOutlook(game, selected);
  if (!result) return <small>区块分按所选标记结算</small>;
  const { before, options, region, team } = result;
  const name = regionName(ownMap(game), region);
  return (
    <div
      className="deployment-estimate"
      data-branches={options.length > 1 || undefined}
      aria-live="polite"
    >
      {options.map(({ label, after, swing }) => (
        <div key={label} className="deployment-result" data-marker={label}>
          <div className="deployment-count">
            <span>
              {options.length > 1 ? label + " · " : ""}
              {name}
              {team ? "队伍" : ""}影响力
            </span>
            <b>
              {before.own} → {after.own}
            </b>
          </div>
          <div className="deployment-standing" data-change={swing}>
            {before.status} → {swing === "追平" ? "追平" : after.status}
            {after.tie && <span> · {after.tie}</span>}
          </div>
          <div className="deployment-points">
            <span>预计{team ? "我队" : "我的"}区块分</span>
            <b>
              {before.points} → {after.points}
            </b>
          </div>
          {before.opponentPoints !== after.opponentPoints && (
            <div className="deployment-opponent">
              <span>{before.opponents > 1 ? "对手各自" : "对手"}区块分</span>
              <b>
                {before.opponentPoints} → {after.opponentPoints}
              </b>
            </div>
          )}
        </div>
      ))}
    </div>
  );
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
      <DeploymentEstimate game={game} selected={selected} />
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
