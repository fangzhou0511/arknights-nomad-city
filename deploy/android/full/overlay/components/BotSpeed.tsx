import { useState } from "react";

const SPEEDS = [
  { name: "慢", ms: 1400 },
  { name: "正常", ms: 650 },
  { name: "快", ms: 150 },
];
const local = () =>
  (window as { nomadBotDelay?: (ms: number) => void }).nomadBotDelay;

/** How long the computer players pause between steps, in a local game. */
export function BotSpeed() {
  const [at, setAt] = useState(() => {
    const ms = Number(localStorage.getItem("nomad:bot-delay") ?? 650);
    return Math.max(
      0,
      SPEEDS.findIndex((s) => s.ms === ms),
    );
  });
  if (!local()) return null;
  return (
    <button
      className="subtle-button"
      onClick={(event) => {
        // The menu stays open, to see the new speed.
        event.stopPropagation();
        const next = (at + 1) % SPEEDS.length;
        setAt(next);
        local()!(SPEEDS[next].ms);
      }}
    >
      人机速度：{SPEEDS[at].name}
    </button>
  );
}
