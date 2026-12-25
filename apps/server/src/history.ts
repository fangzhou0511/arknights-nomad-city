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
    | "v0.33-fan"
    | "v0.33.2-fan"
    | "v0.34-settle";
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
      engine: "v0.34-settle",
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
 * Readings corrected since "v0.26", the rest of the engine being the same.
 * Commands recorded then are replayed under the rules of their time, by flags
 * that are not kept (each is described in the rules' types.ts). Development
 * builds also wrote "v0.28" and "v0.28.1".
 *
 * "v0.32.1" was written by two lines of the project that had corrected
 * different cards, so it has several readings; `rebuild` tries them in turn.
 */
type Reading = Partial<GameState>;
const beforeSettle: Reading = { legacySettle: true };
const beforeSetup: Reading = { ...beforeSettle, legacySecondSeat: true };
const beforeAgnes: Reading = { ...beforeSetup, legacyCards032: true };
const beforeFan: Reading = {
  ...beforeAgnes,
  settled032: "silverash",
  legacyFan: true,
};
const beforeCards: Reading = {
  ...beforeFan,
  settled032: "pioneer",
  legacyCards: true,
};
const beforeCleanup: Reading = { ...beforeCards, listIdleCleanup: true };
const upstream032: Reading = {
  ...beforeSettle,
  legacyFan: true,
  legacyCards: true,
  listIdleCleanup: true,
};
const before032: Reading = {
  ...upstream032,
  ...beforeAgnes,
};
const beforeMobilize: Reading = { ...before032, legacyShift: true };
const READINGS: Record<
  Exclude<NonNullable<HistoryCommand["engine"]>, "v0.25">,
  Reading[]
> = {
  "v0.26": [{ ...beforeMobilize, mobilizePlaces: true }],
  "v0.28": [{ ...beforeMobilize, mobilizePlaces: true }],
  "v0.28.1": [beforeMobilize],
  "v0.29": [before032],
  "v0.32.1": [
    beforeCleanup,
    { ...upstream032, ...beforeSetup },
    // Written by v0.33.2, the second seat already free to pass.
    upstream032,
  ],
  "v0.32.1-cleanup": [beforeCards],
  "v0.33-cards": [beforeFan],
  "v0.33-fan": [{ ...beforeAgnes, settled032: "silverash" }],
  "v0.33.2-fan": [beforeSettle],
  "v0.34-settle": [{}],
};

function applyAsThen(
  state: GameState,
  playerId: string,
  command: Command,
  engine: keyof typeof READINGS,
  reading: number,
  /** Someone steps back later on, perhaps from a card turned up. */
  undone: boolean,
): GameState {
  const flags: Reading = {
    ...(READINGS[engine][reading] ?? READINGS[engine][0]),
    ...(undone ? { legacyReveal: true } : {}),
  };
  const after = {
    ...applyCommand(
      {
        ...state,
        ...flags,
        // Any 建设 could still build from 马丁's blueprints.
        ...(state.oripathy && engine === "v0.26"
          ? { oripathy: { ...state.oripathy, openBlueprints: true } }
          : {}),
      },
      playerId,
      command,
    ),
  };
  for (const flag of Object.keys(flags) as (keyof Reading)[])
    delete after[flag];
  if (after.oripathy) {
    const { openBlueprints: _, ...oripathy } = after.oripathy;
    after.oripathy = oripathy;
  }
  return after;
}

/** What the kept engines know: 「返回行动选择」 came after them. */
type ReplayCommand = Command & {
  type: Exclude<Command["type"], "undo" | "trade">;
};

const sameEvent = (a: GameEvent, b: GameEvent) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Card texts the journal quotes that were later put better, the present
 * wording first. Only the words changed: what the cards do is in `READINGS`.
 */
const REWORDED: string[][] = [
  ["放置或移除 1 个影响力，得 1 个基础资源", "执行黑钢行动，得 1 份基础资源"],
  ["每次收尾限一次，支付 1 指令执行一项本回合未使用的战术行动", "收尾战术"],
  [
    "依次移除每位玩家各 1 个影响力（包括自己），再放置 2 个影响力；一次性。",
    "移除每位玩家（包括自己）各一个影响力，再放置两次影响力；一次性。",
    "移除每位玩家一个影响力；一次性。",
  ],
  ["替换一个影响力，再移动安保。", "部署自己的影响力并移动安保。"],
  [
    "替换一个影响力，之后移动一个安保影响力。",
    "放置一个自己的影响力，之后移动一个安保影响力。",
  ],
  ["使你获得 1 至纯源石。", "使你获得 1 分。"],
];
export function presentWording(text: string) {
  for (const [now, ...before] of REWORDED)
    for (const then of before) text = text.replace(then, now);
  return text;
}
/** The journal as it was written, where a replay differs only in wording. */
function asWritten(state: GameState, final: GameEvent[], from: number) {
  let log = state.log;
  for (let i = from; i < Math.min(log.length, final.length); i++) {
    const [now, then] = [log[i], final[i]];
    if (now.text === then.text) continue;
    if (
      sameEvent(
        { ...now, text: presentWording(now.text), answer: undefined },
        { ...then, text: presentWording(then.text), answer: undefined },
      )
    )
      log = log.with(i, then);
  }
  return log === state.log ? state : { ...state, log };
}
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
  const readings = rows.some(
    (row) => row.kind === "command" && row.body.includes('"engine":"v0.32.1"'),
  )
    ? READINGS["v0.32.1"].length
    : 1;
  for (let reading = 0; reading < readings; reading++) {
    const state = rebuildAs(rows, final, seq, reading);
    if (state) return state;
  }
  return null;
}

function rebuildAs(
  rows: HistoryRow[],
  final: GameState,
  seq: number,
  reading: number,
): GameState | null {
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
          state = applyV024Command(
            state as Parameters<typeof applyV024Command>[0],
            playerId,
            command as ReplayCommand,
          );
        else if (engine === "v0.25")
          state = applyV025Command(
            state as Parameters<typeof applyV025Command>[0],
            playerId,
            command as ReplayCommand,
          );
        else if (Object.hasOwn(READINGS, engine))
          state = applyAsThen(
            state,
            playerId,
            command,
            engine,
            reading,
            j <= undone,
          );
        else break;
      } catch {
        break;
      }
      if (notes) state = { ...state, log: [...state.log, ...notes] };
      if (state.log.length !== next.logLength) break;
      state = asWritten(state, final.log, agreed);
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
