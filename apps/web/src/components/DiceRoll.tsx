import { FAN_DICE_ROLES } from "../../../../packages/rules/src/fan/index.ts";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import {
  PLAYER_COLORS,
  ROLE_BY_ID,
} from "../../../../packages/rules/src/data.ts";
import { assetUrl } from "../resource-media.ts";

/** Journals for role effects that display a die. */
const DICE_ROLES = {
  "o-ceobe": { pattern: /^刻俄柏掷出 (\d)$/, side: "tactic" },
} as const;
const diceRoles = () => ({ ...DICE_ROLES, ...FAN_DICE_ROLES });

export type DiceRoll = {
  seq: number;
  round: number;
  player: string;
  role: string;
  die: number;
  side: "strategy" | "tactic";
};

/** Every die rolled for a role, read from the public journal. */
export function diceRolls(game: PlayerView): DiceRoll[] {
  return game.log.flatMap((e) =>
    Object.entries(diceRoles()).flatMap(([role, { pattern, side }]) => {
      const m = e.actor ? pattern.exec(e.text) : null;
      return m
        ? [
            {
              seq: e.seq,
              round: e.round,
              player: e.actor!,
              role,
              die: Number(m[1]),
              side,
            },
          ]
        : [];
    }),
  );
}

/** The roll a player made this round with a role, if any. */
export function rollThisRound(
  game: PlayerView,
  player: string,
  role: string,
): DiceRoll | undefined {
  return diceRolls(game)
    .filter(
      (r) => r.player === player && r.role === role && r.round === game.round,
    )
    .at(-1);
}

/**
 * The tactic's text split into what each range of the die does, e.g.
 * 「掷骰：1–2 …；3–4 …；5–6 …」, so the rolled range can stand out.
 */
function bands(text: string) {
  const body = text.replace(/^[^0-9]*?(?=\d)/, "").replace(/。$/, "");
  return body.split("；").map((part) => {
    const m = /^(\d)(?:–(\d))?\s*(.*)$/.exec(part);
    return m
      ? { from: Number(m[1]), to: Number(m[2] ?? m[1]), text: m[3] }
      : { from: 0, to: 0, text: part };
  });
}

/**
 * A role's dice tactic with the rolled range highlighted, so anyone opening
 * the card sees what came up without searching the journal.
 */
export function DiceTactic({ text, die }: { text: string; die: number }) {
  return (
    <span className="dice-tactic">
      <span className="dice-rolled-badge">
        <DieFace die={die} /> 掷出 {die}
      </span>
      {bands(text).map((b, i) => (
        <span
          key={i}
          className={
            die >= b.from && die <= b.to ? "dice-band is-rolled" : "dice-band"
          }
        >
          {b.from ? `${b.from === b.to ? b.from : `${b.from}–${b.to}`} ` : ""}
          {b.text}
        </span>
      ))}
    </span>
  );
}

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export function DieFace({ die, large }: { die: number; large?: boolean }) {
  return (
    <span
      className={`die-face${large ? " is-large" : ""}`}
      role="img"
      aria-label={`${die} 点`}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} data-pip={PIPS[die]?.includes(i) || undefined} />
      ))}
    </span>
  );
}

const INK = "#f0cba2";
/** Corner strokes and chevrons, turned to face the centre from each corner. */
const CORNERS = [
  { x: 25, y: 25, turn: -45, line: "9,21 21,9" },
  { x: 75, y: 25, turn: 45, line: "79,9 91,21" },
  { x: 25, y: 75, turn: -135, line: "9,79 21,91" },
  { x: 75, y: 75, turn: 135, line: "79,91 91,79" },
];

/**
 * The entrepreneur's die, after the physical one: dark green with cream
 * engravings in the corners, a wine glass for the 1 and the numeral for
 * every other value (0 and 7 come only from adjusting a roll). Small dice
 * drop the engravings so the value stays readable.
 */
export function EntrepreneurDie({
  value,
  large,
}: {
  value: number;
  large?: boolean;
}) {
  return (
    <span
      className={`entrepreneur-die${large ? " is-large" : ""}`}
      role="img"
      aria-label={`${value} 点`}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <g
          stroke={INK}
          strokeWidth={large ? 4 : 6}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          {large &&
            CORNERS.map((c) => (
              <g key={c.line}>
                <polyline points={c.line} />
                <g
                  transform={`translate(${c.x} ${c.y}) rotate(${c.turn})`}
                  strokeWidth={2.8}
                >
                  {[-4, 0, 4].map((d) => (
                    <polyline
                      key={d}
                      points={`-4,${d - 1.5} 0,${d + 1.5} 4,${d - 1.5}`}
                    />
                  ))}
                </g>
              </g>
            ))}
          {value === 1 && (
            // A slender stemmed glass, tall like the numeral it stands for.
            <g strokeWidth={large ? 3.4 : 5.5}>
              <path d="M42 14 H58 L57 29 Q55.5 40 50 42 Q44.5 40 43 29 Z" />
              <path d="M50 42 V80 M40 84 Q50 79 60 84" />
            </g>
          )}
        </g>
        {value === 1 ? (
          large && (
            <polygon
              fill={INK}
              points="50,20 51,23.6 54.8,23.6 51.7,25.8 52.9,29.4 50,27.2 47.1,29.4 48.3,25.8 45.2,23.6 49,23.6"
            />
          )
        ) : (
          // Lining figures (Georgia's sit at different heights) so every
          // numeral is the same size.
          <text
            x="50"
            y="53"
            textAnchor="middle"
            dominantBaseline="central"
            fill={INK}
            fontSize={large ? 54 : 74}
            fontFamily='Cambria, "Times New Roman", serif'
            style={{ fontVariantNumeric: "lining-nums" }}
          >
            {value}
          </text>
        )}
      </svg>
    </span>
  );
}

/**
 * A roll that just happened at the table, to show once in a window: the
 * roller can't miss what came up, and nor can anyone else. Rolls already in
 * the journal when the table opens, or seen in a review, are not shown.
 */
export function useDiceNotice(game?: PlayerView | null, quiet = false) {
  const seen = useRef<number | null>(null);
  const [pending, setPending] = useState<DiceRoll[]>([]);
  useEffect(() => {
    if (!game) return;
    const rolls = diceRolls(game);
    const last = game.log.at(-1)?.seq ?? 0;
    if (seen.current === null || quiet) {
      seen.current = last;
      return;
    }
    const fresh = rolls.filter((r) => r.seq > seen.current!);
    // An action taken back takes its entries along, so this may go down.
    seen.current = last;
    if (fresh.length) setPending((rolls) => [...rolls, ...fresh]);
  }, [game?.revision, quiet]);
  return {
    roll: quiet ? null : (pending[0] ?? null),
    closeRoll: () => setPending((rolls) => rolls.slice(1)),
  };
}

export function DiceNotice({
  game,
  roll,
  onClose,
}: {
  game: PlayerView;
  roll: DiceRoll;
  onClose: () => void;
}) {
  const role = ROLE_BY_ID[roll.role];
  const p = game.players.find((v) => v.id === roll.player);
  const mine = roll.player === game.me;
  return (
    <div className="dice-notice">
      <img src={assetUrl(role.image)} alt={`${role.name}牌面`} />
      <div>
        <small>
          {p && (
            <b
              className="named-player"
              style={{ "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties}
            >
              {mine ? "你" : p.name}
            </b>
          )}
          的{role.name} · {roll.side === "strategy" ? "策略" : "计谋"}掷骰
        </small>
        <h3>
          <DieFace die={roll.die} large /> 掷出 {roll.die} 点
        </h3>
        <DiceTactic text={role[roll.side]} die={roll.die} />
        <button className="primary-button" onClick={onClose}>
          知道了
        </button>
      </div>
    </div>
  );
}
