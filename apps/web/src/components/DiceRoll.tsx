import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import {
  PLAYER_COLORS,
  ROLE_BY_ID,
} from "../../../../packages/rules/src/data.ts";
import { assetUrl } from "../resource-media.ts";

/** A role whose tactic rolls a die, and how its roll reads in the journal. */
const DICE_ROLES: Record<string, RegExp> = { "o-ceobe": /^刻俄柏掷出 (\d)$/ };

export type DiceRoll = {
  seq: number;
  round: number;
  player: string;
  role: string;
  die: number;
};

/** Every die rolled for a role, read from the public journal. */
export function diceRolls(game: PlayerView): DiceRoll[] {
  return game.log.flatMap((e) =>
    Object.entries(DICE_ROLES).flatMap(([role, pattern]) => {
      const m = e.actor ? pattern.exec(e.text) : null;
      return m
        ? [
            {
              seq: e.seq,
              round: e.round,
              player: e.actor!,
              role,
              die: Number(m[1]),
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
  const body = text.replace(/^掷骰：/, "").replace(/。$/, "");
  return body.split("；").map((part) => {
    const m = /^(\d)–(\d)\s*(.*)$/.exec(part);
    return m
      ? { from: Number(m[1]), to: Number(m[2]), text: m[3] }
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
          {b.from ? `${b.from}–${b.to} ` : ""}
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

/**
 * A roll that just happened at the table, to show once in a window: the
 * roller can't miss what came up, and nor can anyone else. Rolls already in
 * the journal when the table opens, or seen in a review, are not shown.
 */
export function useDiceNotice(game?: PlayerView | null, quiet = false) {
  const seen = useRef<number | null>(null);
  const [roll, setRoll] = useState<DiceRoll | null>(null);
  useEffect(() => {
    if (!game) return;
    const rolls = diceRolls(game);
    const last = game.log.at(-1)?.seq ?? 0;
    if (seen.current === null || quiet) {
      seen.current = last;
      return;
    }
    const fresh = rolls.filter((r) => r.seq > seen.current!);
    seen.current = Math.max(seen.current, last);
    if (fresh.length) setRoll(fresh.at(-1)!);
  }, [game?.revision, quiet]);
  return { roll, closeRoll: () => setRoll(null) };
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
          的{role.name} · 计谋掷骰
        </small>
        <h3>
          <DieFace die={roll.die} large /> 掷出 {roll.die} 点
        </h3>
        <DiceTactic text={role.tactic} die={roll.die} />
        <button className="primary-button" onClick={onClose}>
          知道了
        </button>
      </div>
    </div>
  );
}
