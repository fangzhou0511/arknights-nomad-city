import { useEffect, useRef, useState } from "react";
import type { RoomView } from "../network.ts";

/** A friend whose line drops for a moment is not shown as gone. */
const GRACE = 6000;

export function useSteadySeats(room: RoomView | null): RoomView | null {
  const gone = useRef(new Map<string, number>());
  const last = useRef<RoomView | null>(null);
  const [, again] = useState(0);
  const now = performance.now();
  let next = Infinity;
  const seats = room?.seats.map((seat) => {
    const key = `${room.id}|${seat.id}`;
    if (seat.connected || seat.bot) {
      gone.current.delete(key);
      return seat;
    }
    // Away from the start, as when a table is opened again: nothing to hide.
    if (!gone.current.has(key))
      gone.current.set(key, last.current?.id === room.id ? now : -Infinity);
    const left = gone.current.get(key)! + GRACE - now;
    if (left <= 0) return seat;
    next = Math.min(next, left);
    return { ...seat, connected: true };
  });
  useEffect(() => {
    last.current = room;
  });
  useEffect(() => {
    if (next === Infinity) return;
    const timer = setTimeout(() => again((n) => n + 1), next + 50);
    return () => clearTimeout(timer);
  });
  const kept = useRef<{
    from: RoomView | null;
    key: string;
    to: RoomView | null;
  }>({ from: null, key: "", to: null });
  if (!room || !seats) return room;
  // The same room while nothing about it changed, so nothing redraws.
  const key = seats.map((s) => +s.connected).join("");
  if (kept.current.from !== room || kept.current.key !== key)
    kept.current = {
      from: room,
      key,
      to: seats.every((s, i) => s === room.seats[i])
        ? room
        : { ...room, seats },
    };
  return kept.current.to;
}
