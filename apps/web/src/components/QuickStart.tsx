import { useEffect, useRef, useState } from "react";
import type { useRoom } from "../network.ts";
import { capacity } from "../../../../packages/shared/lobby.ts";

/** Seats the computer players, readies you and starts, one step at a time. */
export function useQuickStart(net: ReturnType<typeof useRoom>) {
  const [job, setJob] = useState<{ id: string; bots: number } | null>(null);
  const sent = useRef("");
  const room = net.room;
  useEffect(() => {
    if (!job || !room) return;
    // Anything unexpected leaves you in the room, to go on by hand.
    if (room.id !== job.id || room.game || net.error) {
      setJob(null);
      return;
    }
    if (net.busy || net.status !== "online") return;
    const bots = room.seats.filter((s) => s.bot).length;
    // A friend who came in the meantime has to say when they are ready.
    if (
      room.seats.some((s) => !s.bot && s.id !== room.me && !s.ready) ||
      room.me !== room.hostId
    ) {
      setJob(null);
      return;
    }
    const step =
      bots < job.bots && room.seats.length < capacity(room)
        ? `bot${bots}`
        : !room.seats.find((s) => s.id === room.me)?.ready
          ? "ready"
          : "start";
    const key = `${job.id}|${step}|${room.revision}`;
    if (sent.current === key) return;
    sent.current = key;
    if (step === "ready") net.send("ready", { ready: true });
    else if (step === "start") net.send("start");
    else net.send("add-bot", { persona: "random", difficulty: "normal" });
  }, [job, room, net.busy, net.status, net.error]);
  return { pending: !!job && !room?.game, begin: setJob };
}
