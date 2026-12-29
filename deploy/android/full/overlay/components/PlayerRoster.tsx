import { useRef, type CSSProperties, type ReactNode } from "react";
import {
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
} from "../../../../packages/rules/src/data.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { EntrepreneurPortrait } from "./EntrepreneurPortrait.tsx";
import { entrepreneurTitle } from "../entrepreneur.ts";
import { useSideSwipe } from "../phone/side-swipe.ts";

/**
 * One button per player, kept at the top while the page below scrolls, so it
 * is always plain whose page this is. A swipe left or right on the page goes
 * on to the next player or back to the one before.
 */
export function PlayerRoster({
  game,
  playerId,
  onChange,
  label,
  children,
}: {
  game: PlayerView;
  playerId: string;
  onChange: (id: string) => void;
  /** What the buttons switch, for screen readers: 城市, 分数, 档案… */
  label: string;
  children: ReactNode;
}) {
  const page = useRef<HTMLDivElement>(null);
  const ids = game.players.map((p) => p.id);
  const at = ids.indexOf(playerId);
  useSideSwipe(
    ids.length > 1,
    page,
    (by) => !!ids[at + by],
    (by) => onChange(ids[at + by]),
  );
  return (
    <>
      <div className="city-roster" role="group" aria-label={`切换${label}`}>
        {game.players.map((p) => (
          <button
            key={p.id}
            className="city-owner"
            style={{ "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties}
            aria-label={`查看${p.name}的${label}`}
            aria-pressed={p.id === playerId}
            title={entrepreneurTitle(p)}
            onClick={() => onChange(p.id)}
          >
            <EntrepreneurPortrait player={p} />
            <span className="city-owner-name">{p.name}</span>
            {p.id === game.me && <small>你</small>}
            <span className="city-owner-symbol" aria-hidden="true">
              {PLAYER_SYMBOLS[p.seat]}
            </span>
          </button>
        ))}
      </div>
      <div className="player-roster-page" ref={page}>
        {children}
      </div>
    </>
  );
}
