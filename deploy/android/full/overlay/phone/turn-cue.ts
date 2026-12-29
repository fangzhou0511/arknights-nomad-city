import { useEffect, useRef, useState } from "react";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { reading, trackTouch } from "./rival-mode.ts";
import { motionLevel } from "./gesture.ts";
import { haptic } from "../haptics.ts";
import { isNextStep } from "./live-step.ts";

const CUE_MS = 700;

/**
 * True for a moment when the others are done and it is my move: one buzz and
 * one light, never again for the same turn. Opening a room on my turn is not
 * an event, and neither is coming back to the app.
 */
export function useTurnCue(
  game: PlayerView | null | undefined,
  on: boolean,
  room: string,
) {
  useEffect(trackTouch, []);
  const before = useRef(game);
  const seen = useRef({ room, round: game?.round ?? 0 });
  const [roundLit, light] = useState(false);
  useEffect(() => {
    const prev = seen.current;
    const round = game?.round ?? 0;
    seen.current = {
      room,
      round: prev.room === room ? Math.max(prev.round, round) : round,
    };
    light(false);
    if (
      !on ||
      !game ||
      prev.room !== room ||
      !isNextStep(before.current, game) ||
      game.phase === "setup" ||
      (round <= prev.round && before.current?.phase !== "setup") ||
      game.phase === "finished" ||
      reading() ||
      motionLevel() !== "full"
    )
      return;
    light(true);
    const t = setTimeout(() => light(false), 520);
    return () => clearTimeout(t);
  }, [game?.round, game?.phase === "setup", room, on]);

  const timer = useRef(0);
  const [lit, setLit] = useState(false);
  useEffect(() => {
    const was = before.current;
    before.current = game;
    const mine = !!game?.actions.length && game.phase !== "finished";
    if (!mine) {
      clearTimeout(timer.current);
      setLit(false);
      return;
    }
    if (!on || !isNextStep(was, game) || was!.actions.length || document.hidden)
      return;
    haptic("turn");
    // Somebody reading a window or looking elsewhere is not to be called away.
    if (
      document.hidden ||
      document.querySelector("dialog[open], .floating-window")
    )
      return;
    setLit(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLit(false), CUE_MS);
  }, [game, on]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { lit, roundLit };
}
