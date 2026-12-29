import type { PlayerView } from "../../../../packages/rules/src/types.ts";

/**
 * Whether `after` is simply the next moment of the same game, seen by the same
 * player. Opening a room, loading a save and stepping through a review swap
 * the table instead: nothing happened there, so nothing may move.
 */
export const isNextStep = (
  before: PlayerView | null | undefined,
  after: PlayerView | null | undefined,
): boolean =>
  !!before &&
  !!after &&
  before.me === after.me &&
  after.revision > before.revision &&
  after.round >= before.round &&
  (after.log.at(-1)?.seq ?? 0) >= (before.log.at(-1)?.seq ?? 0);

/** Motion switched off: show the result, skip the way there. */
export const motionOff = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
