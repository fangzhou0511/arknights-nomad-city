import {
  applyCommand,
  projectView,
} from "../../../../packages/rules/src/engine.ts";
import { determinize } from "../../../../packages/rules/src/bot-lookahead.ts";
import type {
  Command,
  GameEvent,
  GameState,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";

/** The host's message: this seat's own turn with every hidden card redrawn. */
export type Spare = { revision: number; log: number; state: GameState };

/** Sorted keys, so two ways to build the same table read the same. */
function plain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(plain);
  if (!value || typeof value !== "object") return value;
  const all = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(all)
      .sort()
      .filter((key) => all[key] !== undefined)
      .map((key) => [key, plain(all[key])]),
  );
}
/**
 * A short mark of a table; left out is what differs without a difference.
 * Where a choice comes from (`source`) is written by the host alone.
 */
export function print(view: PlayerView | null, whole = false) {
  if (!view) return "none";
  const { log, undo, revision, decision, ...rest } = view;
  const { from, source, ...asked } = (decision ?? {}) as Record<
    string,
    unknown
  >;
  const text = JSON.stringify(
    plain({ ...rest, asked, ...(whole ? { log } : {}) }),
  );
  let a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a =
    Math.imul(a ^ (a >>> 16), 2246822507) ^
    Math.imul(b ^ (b >>> 13), 3266489909);
  b =
    Math.imul(b ^ (b >>> 16), 2246822507) ^
    Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

/** Tables that agree on all this seat can see and on nothing else. */
export type Worlds = GameState[];
const WORLDS = 4;

/** Every pile in another order, so no two worlds turn up the same card. */
function turned(state: GameState, by: number) {
  const turn = (pile: string[]) =>
    pile.push(...pile.splice(0, by % (pile.length || 1)));
  turn(state.facilityDeck);
  turn(state.enterpriseDeck);
  Object.values(state.eventDecks).forEach(turn);
  for (const piles of Object.values(state.companyDecks ?? {}))
    Object.values(piles).forEach(turn);
  return state;
}

/** Null when the spare is not exactly the table on screen. */
export function worldsFor(spare: Spare, view: PlayerView): Worlds | null {
  const seen = new Map(view.log.map((e) => [e.seq, e]));
  // Entries meant for others keep their number, so later ones keep theirs.
  const log = Array.from(
    { length: spare.log },
    (_, i): GameEvent =>
      seen.get(i + 1) ?? {
        seq: i + 1,
        round: 0,
        actor: null,
        text: "",
        visibility: [],
      },
  );
  const first = { ...spare.state, log };
  if (print(projectView(first, view.me)) !== print(view)) return null;
  return Array.from({ length: WORLDS }, (_, i) => {
    if (!i) return first;
    // Others' hands are dealt anew; the piles only change their order.
    const { facilityDeck, enterpriseDeck, eventDecks, companyDecks } = first;
    const piles = { facilityDeck, enterpriseDeck, eventDecks, companyDecks };
    return turned(
      {
        ...determinize(first, view.me, Math.random),
        ...structuredClone(piles),
      },
      i,
    );
  });
}

/**
 * Where a command leads, or null when that depends on something this seat
 * cannot see: then the worlds part, and only the host can say.
 */
export function guess(worlds: Worlds, me: string, command: Command) {
  try {
    const next: Worlds = [];
    let view: PlayerView | null = null,
      mark = "";
    for (const world of worlds) {
      const after = applyCommand(world, me, command);
      const seen = projectView(after, me);
      const now = print(seen, true);
      if (view && now !== mark) return null;
      view ??= seen;
      mark = now;
      next.push(after);
    }
    return { worlds: next, view: view! };
  } catch {
    return null;
  }
}

/** Still the same turn of the same player. */
export const sameTurn = (a: PlayerView, b: PlayerView) =>
  a.phase === "actions" &&
  b.phase === "actions" &&
  !b.parallel &&
  a.round === b.round &&
  a.lap === b.lap &&
  a.active === b.active;
