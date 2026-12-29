import { PLAYER_COLORS } from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import type { RegionChange, SlotPick } from "./influence-change.ts";
import { CommitProblem } from "./CommitProblem.tsx";
import { harvestAccess } from "./HarvestAccess.tsx";
import { ownMap, regionName } from "../board-layout.ts";

const colorOf = (game: PlayerView, id: string | null) =>
  PLAYER_COLORS[game.players.find((p) => p.id === id)?.seat ?? 0];

/** 「C 区影响力 1 → 2」, with a name in front for anybody else. */
export function InfluenceChanges({
  game,
  changes,
}: {
  game: PlayerView;
  changes: RegionChange[];
}) {
  return (
    <ul className="influence-changes">
      {changes.length ? (
        changes.map((c) => (
          <li key={`${c.region}:${c.playerId}`}>
            {c.playerId === game.me ? (
              <span>
                {regionName(ownMap(game), c.region).replace(/([A-Z])$/, "$1 ")}
                影响力
              </span>
            ) : (
              <span>
                <i style={{ background: colorOf(game, c.playerId) }} />
                {regionName(ownMap(game), c.region)}{" "}
                {game.players.find((p) => p.id === c.playerId)?.name}
              </span>
            )}
            <b className={c.after > c.before ? "is-up" : "is-down"}>
              {c.before} → {c.after}
              {c.or !== undefined && ` 或 ${c.or}`}
            </b>
          </li>
        ))
      ) : (
        <li>
          <span>地区影响力不变</span>
        </li>
      )}
    </ul>
  );
}

/**
 * Confirms a piece or place picked on the map, in the corner the placement
 * panel uses, so the map stays in view. Only the phone shows it; a site with
 * different pieces asks which one is meant.
 */
export function TargetPanel({
  game,
  site,
  verb,
  picks,
  shiftCount,
  selected,
  disabled,
  onSelect,
  onCancel,
  onCommit,
}: {
  game: PlayerView;
  site: string;
  verb: string;
  picks: SlotPick[];
  shiftCount?: number;
  selected: LegalAction | null;
  disabled: boolean;
  onSelect: (action: LegalAction) => void;
  onCancel: () => void;
  onCommit: () => void;
}) {
  const from = game.influenceMoves?.[0]?.from;
  const source = from?.slice(0, from.lastIndexOf(":"));
  const chosen =
    picks.find((p) => p.action.id === selected?.id) ??
    // Equal places count as one: the window may have picked the other.
    (picks.length === 1 ? picks[0] : undefined);
  const shifting = shiftCount !== undefined;
  const access = picks.map((p) => {
    const slot = p.action.command.optionId;
    if (verb === "移到") return harvestAccess(game, from, "move", slot);
    if (verb === "移动") return harvestAccess(game, slot, "move");
    if (verb === "替换" && !p.warning)
      return harvestAccess(game, slot, "replace");
    if (verb === "移除" || verb === "替换")
      return harvestAccess(game, slot, "remove");
    return null;
  });
  return (
    <section
      className={`placement-panel target-panel${shifting ? " shift-pick" : ""}`}
      aria-label={shifting ? "选择调度终点" : "目标确认"}
      data-harvest-access={access.some(Boolean) || undefined}
    >
      <header>
        <small>{game.decision?.title}</small>
        <h3>
          {shifting
            ? "起点"
            : verb === "移到"
              ? "移到这里"
              : `${verb || "选择"}影响力`}{" "}
          <span>
            {verb === "移到" && source ? `${source} → ${site}` : site}
          </span>
        </h3>
      </header>
      {picks.length > 1 ? (
        <div className="target-pieces" role="group" aria-label="选哪一个">
          {picks.map((p, i) => (
            <button
              key={p.action.id}
              aria-pressed={p === chosen}
              disabled={disabled}
              onClick={() => onSelect(p.action)}
            >
              <i
                style={{
                  background: p.playerId
                    ? colorOf(game, p.playerId)
                    : "#c8b48a",
                }}
              />
              <span>
                {p.piece || "空位"}
                {access[i]}
              </span>
            </button>
          ))}
        </div>
      ) : (
        picks[0].piece &&
        (!shifting || picks[0].playerId !== game.me) && (
          <p className="target-piece">
            <i
              style={{
                background: picks[0].playerId
                  ? colorOf(game, picks[0].playerId)
                  : "#c8b48a",
              }}
            />
            {picks[0].piece}
          </p>
        )
      )}
      {picks.length === 1 && access[0]}
      {!shifting && chosen?.changes && (
        <InfluenceChanges game={game} changes={chosen.changes} />
      )}
      {chosen?.warning && <p className="target-warning">{chosen.warning}</p>}
      <CommitProblem />
      <div className="placement-controls">
        <button
          className="secondary-button"
          disabled={disabled}
          onClick={onCancel}
        >
          取消
        </button>
        {shifting ? (
          <div className="shift-hint" aria-live="polite">
            {shiftCount ? (
              <>
                点金圈选终点<small>{shiftCount} 处可达</small>
              </>
            ) : (
              "先选棋子"
            )}
          </div>
        ) : (
          <button
            className="primary-button"
            disabled={disabled || !chosen}
            onClick={onCommit}
          >
            {chosen
              ? verb === "移动"
                ? "选目的地"
                : `确认${verb === "移到" ? "移动" : verb || "选择"}`
              : "先选一个"}
          </button>
        )}
      </div>
    </section>
  );
}
