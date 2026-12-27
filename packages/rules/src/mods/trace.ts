import type { GameState } from "../types.ts";
/** Synchronous, scoped to one local bench action. Never attached to game state. */
export type Entry = {
  card: string;
  path: string;
  block: string;
  round: number;
  phase: string;
  actor: string;
  note: string;
  skipped?: boolean;
  failed?: boolean;
  progress?: number;
  threshold?: number;
  hit?: boolean;
  comparisons?: string[];
  direct?: Record<string, number>;
  module?: string;
  stack?: string[];
};
const declined = new WeakMap<object, Entry>();
export function idleOption(option: object) {
  if (active && sink) declined.set(option, active);
}
export function choiceTrace(option?: object): Entry[] {
  const from = option && declined.get(option);
  return from
    ? [
        {
          card: from.card,
          ...(from.module ? { module: from.module } : {}),
          actor: from.actor,
          round: from.round,
          phase: from.phase,
          path: from.path,
          block: from.block,
          skipped: true,
          note: "主动放弃",
        },
      ]
    : [];
}
const sources = new WeakMap<object, Entry>();
export function tag(step: object, row: Entry) {
  sources.set(step, row);
}
export function track(step: object) {
  return sink ? sources.get(step) : undefined;
}
export function actual(
  row: Entry,
  before: Record<string, number>,
  after: Record<string, number>,
) {
  const values = (row.direct ??= {});
  for (const key of Object.keys(after))
    values[key] = (values[key] ?? 0) + after[key] - before[key];
}
let sink: Entry[] | undefined;
let active: Entry | undefined;
type Inspect = (row: Entry, game: GameState) => void;
let inspect: Inspect | undefined;
export function observing<T>(
  list: Entry[],
  work: () => T,
  beforeBlock?: Inspect,
) {
  const previousInspector = inspect;
  inspect = beforeBlock;
  const old = sink,
    previous = active;
  sink = list;
  active = undefined;
  try {
    return work();
  } finally {
    sink = old;
    active = previous;
    inspect = previousInspector;
  }
}
export function watchBlock(
  card: string,
  path: string,
  block: string,
  round: number,
  phase: string,
  actor: string,
  game?: GameState,
  module?: string,
  frames?: readonly { p: string }[],
) {
  active = undefined;
  if (!sink || sink.length >= 200) return;
  const row: Entry = { card, path, block, round, phase, actor, note: "执行" };
  if (module) row.module = module;
  if (frames && inspect)
    row.stack = frames
      .slice(0, 60)
      .map((f) => f.p)
      .reverse();
  sink.push(row);
  if (game && inspect) inspect(row, game);
  return (active = row);
}
const hidden = new WeakSet<Entry>();
export function hideComparison() {
  if (active) {
    active.comparisons = undefined;
    hidden.add(active);
  }
}
export function comparison(a: unknown, op: string, b: unknown) {
  if (!active || hidden.has(active) || (active.comparisons?.length ?? 0) >= 4)
    return;
  const label = (v: unknown) =>
    typeof v === "object" ? "…" : String(v).slice(0, 40);
  (active.comparisons ??= []).push(label(a) + " " + op + " " + label(b));
}
export function noteFailure(note: string) {
  if (active) {
    active.note = note;
    active.failed = true;
  }
}
export function describeChange(note: string) {
  if (active) active.note = note;
}
export function tracing() {
  return !!sink;
}
