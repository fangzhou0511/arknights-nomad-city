import { useEffect, useRef, useState } from "react";
import type { useRoom } from "../network.ts";
import { fanSelection } from "../../../../packages/shared/fan-cards.ts";
import { DIFFICULTY_INFO } from "../../../../packages/rules/src/bot-personas.ts";

/** What a game against the computer is set up with; the last one is kept. */
export type QuickSetup = {
  bots: number;
  difficulty: keyof typeof DIFFICULTY_INFO;
  expansion: boolean;
  oripathy: boolean;
  expert: boolean;
  fanCards: string[];
};
const KEY = "nomad:quick";

export function lastSetup(): QuickSetup | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return saved &&
      saved.bots >= 1 &&
      saved.bots <= 3 &&
      saved.difficulty in DIFFICULTY_INFO &&
      Array.isArray(saved.fanCards)
      ? // Cards of a pack that has left the workshop are gone.
        { ...saved, fanCards: fanSelection(saved.fanCards) }
      : null;
  } catch {
    return null;
  }
}
export function keepSetup(setup: QuickSetup) {
  try {
    localStorage.setItem(KEY, JSON.stringify(setup));
  } catch {
    /* Storage blocked: the next game starts from the defaults. */
  }
}
const modeName = (s: Pick<QuickSetup, "expansion" | "oripathy" | "expert">) =>
  s.oripathy
    ? `感染者${s.expert ? " · 企业家" : ""}`
    : s.expansion
      ? "企业扩展"
      : "基础版";

/** Seats the computer players, readies you and starts, one step at a time. */
export function useQuickStart(net: ReturnType<typeof useRoom>) {
  const [job, setJob] = useState<{ id: string; setup: QuickSetup } | null>(
    null,
  );
  const sent = useRef("");
  const room = net.room;
  useEffect(() => {
    if (!job || room?.id !== job.id) return;
    // Anything unexpected leaves you in the room, to go on by hand.
    if (room.game || net.error) {
      setJob(null);
      return;
    }
    if (net.busy || net.status !== "online") return;
    const bots = room.seats.filter((s) => s.bot).length;
    const step =
      bots < job.setup.bots
        ? `bot${bots}`
        : !room.seats.find((s) => s.id === room.me)?.ready
          ? "ready"
          : "start";
    if (sent.current === `${job.id}|${step}|${room.revision}`) return;
    sent.current = `${job.id}|${step}|${room.revision}`;
    if (step === "ready") net.send("ready", { ready: true });
    else if (step === "start") net.send("start");
    else
      net.send("add-bot", {
        persona: "random",
        difficulty: job.setup.difficulty,
      });
  }, [job, room, net.busy, net.status, net.error]);
  return { pending: !!job && !room?.game, begin: setJob };
}

/** The same game as last time, from the title screen. */
export function PlayAgain({
  disabled,
  onQuick,
}: {
  disabled: boolean;
  onQuick: (setup: QuickSetup) => void;
}) {
  const [setup] = useState(lastSetup);
  if (!setup) return null;
  return (
    <button
      className="primary-button launch-button resume-last"
      disabled={disabled}
      onClick={() => onQuick(setup)}
    >
      <span>照上次开一局</span>
      <small>
        {setup.bots} 个{DIFFICULTY_INFO[setup.difficulty].name}人机 ·{" "}
        {modeName(setup)}
      </small>
    </button>
  );
}

export function QuickStart({
  mode,
  disabled,
  onQuick,
}: {
  mode: Omit<QuickSetup, "bots" | "difficulty">;
  disabled: boolean;
  onQuick: (setup: QuickSetup) => void;
}) {
  const last = useRef(lastSetup()).current;
  const [bots, setBots] = useState(last?.bots ?? 2);
  const [difficulty, setDifficulty] = useState<QuickSetup["difficulty"]>(
    last?.difficulty ?? "normal",
  );
  return (
    <div className="quick-start">
      <fieldset disabled={disabled}>
        <legend>人机数量</legend>
        {[1, 2, 3].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={bots === n}
            onClick={() => setBots(n)}
          >
            {n} 个
          </button>
        ))}
      </fieldset>
      <fieldset disabled={disabled}>
        <legend>人机难度</legend>
        {Object.entries(DIFFICULTY_INFO).map(([id, info]) => (
          <button
            key={id}
            type="button"
            aria-pressed={difficulty === id}
            onClick={() => setDifficulty(id as QuickSetup["difficulty"])}
          >
            {info.name}
          </button>
        ))}
      </fieldset>
      <button
        type="button"
        className="primary-button"
        disabled={disabled}
        onClick={() => onQuick({ ...mode, bots, difficulty })}
      >
        直接开局 →
      </button>
      <small>
        玩法：{modeName(mode)}
        {mode.fanCards.length ? ` · 同人 ${mode.fanCards.length} 张` : ""}
        （在右边选）
      </small>
    </div>
  );
}
