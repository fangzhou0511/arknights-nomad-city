import { PLAYER_COLORS } from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { slotPicks, type RegionChange } from "./influence-change.ts";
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

/** What removing, replacing or moving the chosen piece does to the region
 * counts and to who may harvest there, beside the confirm button. */
export function SlotOutlook({
  game,
  action,
}: {
  game: PlayerView;
  action: LegalAction;
}) {
  const slot = action.command.optionId;
  const found = action.target ? slotPicks(game, action.target) : null;
  if (!slot || !found?.verb) return null;
  const { verb, picks } = found;
  // Equal places are one entry, so the chosen one may stand for another.
  const owner = (id: string) =>
    game.sites[action.target!]?.slots[Number(id.split(":").at(-1))] ?? null;
  const pick =
    picks.find((p) => p.action.id === action.id) ??
    picks.find((p) => p.playerId === owner(slot));
  if (!pick?.changes) return null;
  const from = game.influenceMoves?.[0]?.from;
  const access =
    verb === "移到"
      ? harvestAccess(game, from, "move", slot)
      : harvestAccess(
          game,
          slot,
          verb === "移动"
            ? "move"
            : verb === "替换" && !pick.warning
              ? "replace"
              : "remove",
        );
  return (
    <div className="slot-outlook">
      <InfluenceChanges game={game} changes={pick.changes} />
      {access}
      {pick.warning && <small className="slot-warning">{pick.warning}</small>}
    </div>
  );
}
