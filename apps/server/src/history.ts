import {
  applyCommand,
  projectView,
} from "../../../packages/rules/src/engine.ts";
import type {
  Command,
  GameEvent,
  GameState,
  PlayerView,
} from "../../../packages/rules/src/types.ts";
import { applyCommand as applyV024Command } from "./replay/v024/engine.ts";
import { applyCommand as applyV025Command } from "./replay/v025/engine.ts";

/**
 * How a room's game came to be, row by row, so a finished game can be shown
 * as it stood at any journal entry. A game starts from a snapshot (the new
 * game, or a loaded save), then moves only by commands; the rule engine is
 * deterministic, its random state lives in the game, so replaying the same
 * commands from the same snapshot gives the same states. Checkpoints are
 * snapshots taken at the start of each round, so a replay never runs far.
 */
export type HistoryKind = "start" | "load" | "checkpoint" | "command";
export type HistoryRow = {
  seq: number;
  kind: HistoryKind;
  /** The game's log length after this row. */
  logLength: number;
  body: string;
};
export type HistoryCommand = {
  playerId: string;
  command: Command;
  /** Untagged commands were recorded by the v0.24.0 replay engine. */
  engine?:
    | "v0.25"
    | "v0.26"
    | "v0.28"
    | "v0.28.1"
    | "v0.29"
    | "v0.32.1"
    | "v0.32.1-cleanup"
    | "v0.33-cards"
    | "v0.33-fan";
  /**
   * Journal entries the server added after the command itself, such as a
   * bot's remarks; replayed as they were written.
   */
  notes?: GameEvent[];
};

export function snapshotRow(
  kind: Exclude<HistoryKind, "command">,
  game: GameState,
) {
  return { kind, logLength: game.log.length, body: JSON.stringify(game) };
}
export function commandRow(
  game: GameState,
  playerId: string,
  command: Command,
  notes?: GameEvent[],
) {
  return {
    kind: "command" as const,
    logLength: game.log.length,
    body: JSON.stringify({
      playerId,
      command,
      engine: "v0.33-fan",
      ...(notes?.length ? { notes } : {}),
    } satisfies HistoryCommand),
  };
}
/** The rows to record after a command moved `before` to `after`. */
export function commandRows(
  before: GameState,
  after: GameState,
  playerId: string,
  command: Command,
  notes?: GameEvent[],
) {
  return [
    commandRow(after, playerId, command, notes),
    ...(after.round !== before.round && after.phase !== "finished"
      ? [snapshotRow("checkpoint", after)]
      : []),
  ];
}

/**
 * Readings corrected since "v0.26", the rest of the engine being the same:
 * any 建设 could build from 马丁's blueprints, and 动员配套体系 placed an
 * influence instead of replacing one. Commands recorded then are replayed
 * under the rule of their time; the flags are not kept. Development builds
 * also wrote "v0.28" (only the blueprints corrected) and "v0.28.1" (both).
 */
function applyAsThen(
  state: GameState,
  playerId: string,
  command: Command,
  engine: "v0.26" | "v0.28" | "v0.28.1",
): GameState {
  const {
    mobilizePlaces: _,
    legacyShift: _shift,
    ...after
  } = applyListingAll(
    {
      ...state,
      legacyShift: true,
      mobilizePlaces: engine !== "v0.28.1",
      ...(state.oripathy && engine === "v0.26"
        ? { oripathy: { ...state.oripathy, openBlueprints: true } }
        : {}),
    },
    playerId,
    command,
  );
  if (after.oripathy) {
    const { openBlueprints: _, ...oripathy } = after.oripathy;
    after.oripathy = oripathy;
  }
  return after;
}

/**
 * Until "v0.32.1" 拓荒企业家's 1B placed two influence. Only the command that
 * picks a dilemma side reads the flag, and the result does not keep it.
 */
function applyTwoPlaced(
  state: GameState,
  playerId: string,
  command: Command,
  apply: typeof applyCommand,
): GameState {
  if (!state.oripathy || state.decision?.kind !== "o:dilemma")
    return apply(state, playerId, command);
  const after = apply(
    { ...state, oripathy: { ...state.oripathy, firstPlacesTwo: true } },
    playerId,
    command,
  );
  const { firstPlacesTwo: _, ...oripathy } = after.oripathy!;
  return { ...after, oripathy };
}

/** Until "v0.33-fan" two fan cards were read otherwise (see `legacyFan`). */
const applyOldFan: typeof applyCommand = (state, playerId, command) => {
  const { legacyFan: _, ...after } = applyCommand(
    { ...state, legacyFan: true },
    playerId,
    command,
  );
  return after;
};

/**
 * Until "v0.33-cards" four cards gave something other than their faces show
 * (see `legacyCards`). They can come up in any command, so all are replayed so.
 */
const applyOldCards: typeof applyCommand = (state, playerId, command) => {
  const { legacyCards: _, ...after } = applyOldFan(
    { ...state, legacyCards: true },
    playerId,
    command,
  );
  return after;
};

/**
 * Until "v0.32.1-cleanup" the cleanup order also listed effects that could do
 * nothing. Any command can lead into the cleanup, so all are replayed so.
 */
const applyListingAll: typeof applyCommand = (state, playerId, command) => {
  const { listIdleCleanup: _, ...after } = applyOldCards(
    { ...state, listIdleCleanup: true },
    playerId,
    command,
  );
  return after;
};

/** What the kept engines know: 「返回行动选择」 came after them. */
type ReplayCommand = Command & { type: Exclude<Command["type"], "undo"> };

const sameEvent = (a: GameEvent, b: GameEvent) =>
  JSON.stringify(a) === JSON.stringify(b);
function agrees(log: GameEvent[], final: GameEvent[], from: number) {
  if (log.length > final.length) return false;
  for (let i = from; i < log.length; i++)
    if (!sameEvent(log[i], final[i])) return false;
  return true;
}

/**
 * The game as it stood once journal entry `seq` had been written: the state
 * after the command (or the start) that wrote it. Only states whose whole
 * log agrees with the final log count, so a branch abandoned by loading a
 * save is never shown, and nothing is guessed: if the rows cannot rebuild
 * that moment, the answer is null.
 */
export function rebuild(
  rows: HistoryRow[],
  final: GameState,
  seq: number,
): GameState | null {
  if (!Number.isSafeInteger(seq) || seq < 1 || seq > final.log.length)
    return null;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.kind === "command") continue;
    // A snapshot already holding the entry is the answer only for the
    // game's start; later ones came after it was written.
    if (row.logLength >= seq && row.kind !== "start") continue;
    let state = JSON.parse(row.body) as GameState;
    if (!agrees(state.log, final.log, 0)) continue;
    if (state.log.length >= seq) return state;
    // A player who steps back out of an action takes its entries back out of
    // the journal. Between the action and that step the log does not agree
    // with the final one, which is looked for again after the step.
    const undone = rows.findLastIndex(
      (row) => row.kind === "command" && row.body.includes('"type":"undo"'),
    );
    let agreed = state.log.length;
    for (let j = i + 1; j < rows.length; j++) {
      const next = rows[j];
      if (next.kind === "start" || next.kind === "load") break;
      if (next.kind === "checkpoint") continue;
      const { playerId, command, engine, notes } = JSON.parse(
        next.body,
      ) as HistoryCommand;
      try {
        if (engine === undefined)
          state = applyV024Command(state, playerId, command as ReplayCommand);
        else if (engine === "v0.25")
          state = applyV025Command(state, playerId, command as ReplayCommand);
        else if (
          engine === "v0.26" ||
          engine === "v0.28" ||
          engine === "v0.28.1"
        )
          state = applyTwoPlaced(state, playerId, command, (s, id, c) =>
            applyAsThen(s, id, c, engine),
          );
        else if (engine === "v0.29")
          state = applyTwoPlaced(state, playerId, command, applyListingAll);
        else if (engine === "v0.32.1")
          state = applyListingAll(state, playerId, command);
        else if (engine === "v0.32.1-cleanup")
          state = applyOldCards(state, playerId, command);
        else if (engine === "v0.33-cards")
          state = applyOldFan(state, playerId, command);
        else if (engine === "v0.33-fan")
          state = applyCommand(state, playerId, command);
        else break;
      } catch {
        break;
      }
      if (notes) state = { ...state, log: [...state.log, ...notes] };
      if (state.log.length !== next.logLength) break;
      agreed = Math.min(agreed, state.log.length);
      if (!agrees(state.log, final.log, agreed)) {
        if (j >= undone) break;
        continue;
      }
      agreed = state.log.length;
      if (state.log.length >= seq) return state;
    }
  }
  return null;
}

/** A read-only view of a rebuilt game: nothing in it can be acted on. */
export function reviewView(state: GameState, playerId: string): PlayerView {
  const view = projectView(state, playerId, { historical: true });
  return { ...view, actions: [], decision: null, parallel: null };
}
