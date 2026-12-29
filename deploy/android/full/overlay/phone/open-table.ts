import { useEffect } from "react";
import type { RoomView } from "../network.ts";
import {
  isFar,
  mayReopen,
  openTable,
  table,
  useHosting,
} from "./table-link.ts";

const friends = (room: RoomView) => room.seats.filter((s) => !s.bot).length > 1;

/**
 * A record is made on the phone that keeps the game and holds every hand, so
 * a game with friends has to be over first.
 */
export const mayExport = (room: RoomView) =>
  !isFar(room.id) &&
  (!friends(room) || room.game?.phase === "finished" || !!room.ended);

/**
 * A game with friends that is kept on this phone needs its door open: coming
 * back to one, however it was left, opens it again without being asked.
 */
export function useOpenTable(room: RoomView | null) {
  const hosting = useHosting();
  const own = !!table() && !!room && room.me === room.hostId && !isFar(room.id);
  const over = !!room && (room.game?.phase === "finished" || !!room.ended);
  const missing =
    own && !!room.game && !over && friends(room) && hosting.room !== room.id;
  useEffect(() => {
    if (missing && mayReopen(room!.id)) openTable(room!.id);
  }, [missing, room?.id]);
  useEffect(() => {
    if (own && over) table()!.done(room!.id);
  }, [own, over, room?.id]);
  // A game against the computer needs neither the chat nor the invitation.
  const talk = !!room && (friends(room) || hosting.room === room.id);
  useEffect(() => {
    document.documentElement.classList.toggle("with-friends", talk);
    return () => document.documentElement.classList.remove("with-friends");
  }, [talk]);
}
/** Just opened and nobody here yet: show how to get in at once. */
useOpenTable.fresh = (room: RoomView) =>
  !room.game && room.seats.length === 1 && table()?.get().room === room.id;
