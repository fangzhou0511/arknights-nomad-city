import { useSyncExternalStore } from "react";

/** The games the player marked as favourites, by room code. */
const KEY = "nomad:favourites";
const listeners = new Set<() => void>();
let kept: ReadonlySet<string> | undefined;
function read(): ReadonlySet<string> {
  if (kept) return kept;
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    kept = new Set(Array.isArray(list) ? list.map(String) : []);
  } catch {
    kept = new Set();
  }
  return kept;
}
export function setFavourite(id: string, on: boolean) {
  const next = new Set(read());
  if (on) next.add(id);
  else next.delete(id);
  localStorage.setItem(KEY, JSON.stringify([...next]));
  kept = next;
  listeners.forEach((tell) => tell());
}
export function useFavourites() {
  return useSyncExternalStore((tell) => {
    listeners.add(tell);
    return () => {
      listeners.delete(tell);
    };
  }, read);
}

/** Sent after a game was deleted, so the title screen stops offering it. */
export const GAME_DELETED = "nomad:game-deleted";
/** Forget what this browser holds of a deleted game: its seat and its star. */
export function forgetGame(id: string) {
  setFavourite(id, false);
  for (const key of ["seat", "pending", "claim"])
    localStorage.removeItem(`nomad:${key}:${id}`);
  if (localStorage.getItem("nomad:last-room") === id)
    localStorage.removeItem("nomad:last-room");
  window.dispatchEvent(new CustomEvent(GAME_DELETED, { detail: id }));
}
