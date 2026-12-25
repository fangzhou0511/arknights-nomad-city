import type { Command, GameState, Player } from "./types.ts";

/**
 * Stepping back out of an action that has not finished. The table as it stood
 * before the action is kept beside the game while the action waits for its
 * owner's next choice, and only for as long as nothing has been paid, gained,
 * drawn, shown or moved on the map since: `untouched` compares everything
 * except the few fields that choosing alone moves.
 */
export type Rollback = {
  actor: string;
  /** What is being stepped out of, 「建设」. */
  label: string;
  /** The journal's length before the action. */
  logLength: number;
  state: Omit<GameState, "log" | "rollback">;
};

const OPENERS: Command["type"][] = ["main", "special", "ability", "declare"];

/** Moved by choosing alone; everything else, the map included, counts. */
const FREE: (keyof GameState)[] = [
  "revision",
  "queue",
  "decision",
  "cause",
  "log",
  "logWallets",
  "rollback",
  "parallel",
  "mainDone",
  "mainRemaining",
  "ordinaryMainRemaining",
  "extraOnly",
  "players",
];
/** Publicly revealing any covered card cannot be undone. */
const FREE_SELF: (keyof Player)[] = ["claims", "oripathy"];
/** What stepping back used to forgive as well, see `legacyReveal`. */
const FREE_REVEAL: (keyof Player)[] = [
  ...FREE_SELF,
  "revealed",
  "roleUsedThisTurn",
  "played",
  "coveredFlows",
  "discard",
  "fanDual",
];

function same(a: object, b: object, skip: string[]): boolean {
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (skip.includes(key) || left[key] === right[key]) continue;
    if (JSON.stringify(left[key]) !== JSON.stringify(right[key])) return false;
  }
  return true;
}

function untouched(before: Rollback["state"], now: GameState, actor: string) {
  return (
    same(before, now, FREE) &&
    before.players.length === now.players.length &&
    before.players.every((p, i) => {
      const q = now.players[i];
      return (
        same(
          p,
          q,
          p.id !== actor ? [] : now.legacyReveal ? FREE_REVEAL : FREE_SELF,
        ) &&
        // Turning over a dilemma is a right used up as well; markers are paid.
        (p.id !== actor ||
          (same(p.oripathy ?? {}, q.oripathy ?? {}, ["dilemmas"]) &&
            p.oripathy?.dilemmas.length === q.oripathy?.dilemmas.length))
      );
    })
  );
}

/** The way back to keep with `next`, the state `command` led to. */
export function rollbackAfter(
  original: GameState,
  next: GameState,
  id: string,
  command: Command,
  label: string,
): Rollback | undefined {
  const decision = next.decision;
  if (
    next.phase !== "actions" ||
    next.parallel ||
    next.active !== original.active ||
    next.players[next.active]?.id !== id ||
    !decision ||
    decision.playerId !== id ||
    // A secret choice can show cards no one may see and then choose again.
    decision.private ||
    // A game replayed under older rules, which knew no way back.
    original.legacyShift ||
    original.mobilizePlaces
  )
    return undefined;
  let back = original.rollback;
  if (
    !original.decision &&
    (OPENERS.includes(command.type) ||
      (original.legacyReveal && command.type === "role"))
  ) {
    const { log, rollback: _, ...state } = original;
    back = { actor: id, label, logLength: log.length, state };
  }
  return back?.actor === id && untouched(back.state, next, id)
    ? back
    : undefined;
}

/** The table before the action, its entries taken back out of the journal. */
export function rolledBack(original: GameState): GameState {
  const { state, logLength } = original.rollback!;
  return {
    ...structuredClone(state),
    log: structuredClone(original.log.slice(0, logLength)),
    revision: original.revision,
  };
}
