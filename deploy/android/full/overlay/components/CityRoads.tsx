import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { neutralAt } from "../../../../packages/rules/src/fan/pieces.ts";
import "./CityRoads.css";

// The road and the destination are both cleared. A player's own pieces stay.
// A skill can displace pieces instead of removing them.
function consequence(game: PlayerView, sites: string[]) {
  let opponents = 0,
    others = 0;
  for (const id of new Set(sites)) {
    game.sites[id]?.slots.forEach((owner, index) => {
      const slot = id + ":" + index;
      if (game.oripathy?.security.includes(slot) || neutralAt(game, slot))
        others++;
      else if (owner && owner !== game.me) opponents++;
    });
  }
  const count = opponents + others;
  if (!count) return "不移除棋子";
  if (
    game.decision &&
    "cityShifts" in game.decision &&
    game.decision.cityShifts
  )
    return `影响 ${count} 枚棋子`;
  return others ? `移除 ${count} 枚棋子` : `移除对手 ${opponents} 枚`;
}

export function CityRoads({
  game,
  actions,
  selected,
  onSelect,
  disabled,
}: {
  game: PlayerView;
  actions: LegalAction[];
  selected: LegalAction | null;
  onSelect: (a: LegalAction) => void;
  disabled: boolean;
}) {
  return (
    <div className="city-roads" role="group" aria-label="选择经过的航道">
      {actions.map((action) => {
        const option = game.decision?.options.find(
          (o) => o.id === action.command.optionId,
        );
        const roads = option?.preview?.roads;
        const target = action.target!;
        const picked = action.id === selected?.id;
        const cost = action.label.startsWith(target + " · ")
          ? action.label.slice(target.length + 3)
          : action.label;
        return (
          <button
            key={action.id}
            disabled={disabled}
            data-city-path={action.command.optionId}
            aria-pressed={picked}
            onClick={() => onSelect(action)}
          >
            <b>{roads?.join("、") || action.command.optionId}</b>
            <span>{roads && consequence(game, [...roads, target])}</span>
            <strong>{cost}</strong>
          </button>
        );
      })}
    </div>
  );
}
