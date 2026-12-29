import { useEffect, useRef, useState } from "react";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { siteLayout } from "../board-layout.ts";
import { motionLevel } from "../phone/gesture.ts";
import { isNextStep } from "../phone/live-step.ts";
import { rivalNews } from "../rival-deeds.ts";

export type Landing = { key: number; sites: string[] };
/** A little over the 180 ms the light itself takes (phone/motion.css). */
const GONE_MS = 260;

/** Where my own command put something down, from two public states. */
export function landingSites(before: PlayerView, after: PlayerView): string[] {
  const mine = (game: PlayerView) =>
    game.players.find((p) => p.id === after.me)?.city;
  const city = mine(after);
  return [
    ...new Set([
      ...rivalNews(before, after)
        .sites.filter((s) => s.by === after.me && !s.change?.startsWith("−"))
        .map((s) => s.id),
      ...(city && city !== mine(before) ? [city] : []),
    ]),
  ];
}

/**
 * Lights the place once when a command I sent comes back settled. A place
 * only picked, a refused command, what others do, a reopened room and a
 * review light nothing.
 */
export function useLanding(
  game: PlayerView | null | undefined,
  busy: boolean,
  on: boolean,
): Landing | null {
  const before = useRef({ game, busy });
  const sent = useRef(false);
  const timer = useRef(0);
  const [landing, setLanding] = useState<Landing | null>(null);
  useEffect(() => {
    const was = before.current;
    before.current = { game, busy };
    if (busy && !was.busy) sent.current = true;
    if (game === was.game) {
      if (!busy) sent.current = false;
      return;
    }
    const answered = sent.current;
    if (!busy) sent.current = false;
    if (!answered || !isNextStep(was.game, game)) return;
    sent.current = false;
    if (!on || document.hidden || motionLevel() === "off") return;
    const sites = landingSites(was.game!, game!);
    if (!sites.length) return;
    setLanding({ key: game!.revision, sites });
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLanding(null), GONE_MS);
  }, [game, busy, on]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return on ? landing : null;
}

export function MapLanding({
  game,
  landing,
}: {
  game: PlayerView;
  landing: Landing;
}) {
  return (
    <g className="map-landing" aria-hidden="true" pointerEvents="none">
      {landing.sites.map((id) => {
        const { frame } = siteLayout(game, id);
        return (
          <rect
            key={`${landing.key}:${id}`}
            data-landing={id}
            x={frame.x - 5}
            y={frame.y - 5}
            width={frame.w + 10}
            height={frame.h + 10}
            rx="7"
          />
        );
      })}
    </g>
  );
}
