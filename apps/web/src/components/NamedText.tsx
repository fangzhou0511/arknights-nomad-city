import type { CSSProperties } from "react";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { PLAYER_COLORS } from "../../../../packages/rules/src/data.ts";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Shows a choice's text with every player's name in that player's colour, as
 * the journal does, so "人机企业家 3 的影响力" says at a glance whose piece it
 * is. A name only counts as a whole word, so a player called "A" leaves the
 * site "A-01" alone.
 */
export function NamedText({ game, text }: { game: PlayerView; text: string }) {
  const players = [...game.players]
    .filter((p) => p.name)
    .sort((a, b) => b.name.length - a.name.length);
  if (!players.length) return <>{text}</>;
  const pattern = new RegExp(
    `(?<![\\w-])(${players.map((p) => escape(p.name)).join("|")})(?![\\w-])`,
    "g",
  );
  const parts = text.split(pattern);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) => {
        const p = i % 2 ? players.find((v) => v.name === part) : undefined;
        return p ? (
          <b
            key={i}
            className="named-player"
            style={{ "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties}
          >
            {part}
          </b>
        ) : (
          part
        );
      })}
    </>
  );
}
