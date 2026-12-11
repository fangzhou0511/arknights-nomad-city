import type { CSSProperties } from "react";
import type { LadderRow } from "./enterprise-content.ts";

/** A department's levels, top down, with the players standing on each. */
export function LabLadder({ rows }: { rows: LadderRow[] }) {
  return (
    <ol className="lab-ladder">
      {rows.map((row) => (
        <li
          key={row.level}
          className={row.players.some((p) => p.me) ? "is-mine" : ""}
        >
          <b>{row.level}</b>
          <span>{row.text}</span>
          <span className="lab-ladder-players">
            {row.players.map((p) => (
              <em
                key={p.name}
                style={{ "--seat-color": p.color } as CSSProperties}
              >
                {p.name}
              </em>
            ))}
          </span>
        </li>
      ))}
    </ol>
  );
}
