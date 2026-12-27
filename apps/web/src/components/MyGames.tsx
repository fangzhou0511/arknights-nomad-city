import { useEffect, useState } from "react";
import { readCredential, savedRooms, type RoomView } from "../network.ts";
import { assetUrl } from "../resource-media.ts";
import { GameLibrary, Face } from "./GameLibrary.tsx";
import { gameFetch } from "../transport.ts";

export type OwnGame = Pick<
  RoomView,
  "id" | "phase" | "round" | "ended" | "expansion" | "oripathy" | "expert"
> & {
  updatedAt: string;
  /** How many rounds this game has; older servers do not say. */
  rounds?: number;
  seats: { name: string }[];
  /** This browser's own entrepreneur, once chosen. */
  entrepreneur: string | null;
  saves: number;
  /** Final scores, best first; empty until the game is over. */
  scores: { name: string; mine: boolean; total: number; rank: number }[];
};

/** The server answers for this many seats at a time. */
const BATCH = 20;
/** Unfinished games listed on the page itself; the window holds them all. */
const LATEST = 2;

export const isFinished = (game: OwnGame) => game.phase === "finished";
export function progress(game: OwnGame) {
  if (game.phase === "lobby") return "集结中";
  return game.ended
    ? `已结束 · 第 ${game.round ?? 1} 回合`
    : `第 ${game.round ?? 1} / ${game.rounds ?? 8} 回合`;
}

/** Every game this browser holds a seat in, the last one played first. */
async function ownGames(): Promise<OwnGame[]> {
  if (import.meta.env.MODE === "android")
    return (await import("../android/local.ts")).games();
  const seats = savedRooms().map((id) => ({ id, token: readCredential(id) }));
  const games: OwnGame[] = [];
  for (let i = 0; i < seats.length; i += BATCH) {
    const response = await gameFetch("/api/games", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seats: seats.slice(i, i + BATCH) }),
    });
    // What has been read so far is still worth showing.
    if (!response.ok) break;
    games.push(...((await response.json()) as { games: OwnGame[] }).games);
  }
  return games.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Games this browser holds a seat in, read from the saved seat credentials.
 * Every game is saved as it is played, so one click picks it up again without
 * the room code. The latest unfinished ones are listed here; the window has
 * the rest, the finished games and their save slots.
 */
export function useOwnGames() {
  const [games, setGames] = useState<OwnGame[]>([]);

  useEffect(() => {
    let active = true;
    ownGames()
      .catch(() => [])
      .then((list) => active && setGames(list));
    return () => {
      active = false;
    };
  }, []);
  return games;
}
export function MyGames({
  onResume,
  games,
}: {
  onResume: (id: string) => void;
  games: OwnGame[];
}) {
  const [library, setLibrary] = useState(false);
  if (!games.length) return null;
  const open = games.filter((game) => !isFinished(game));
  const finished = games.length - open.length;
  return (
    <section className="my-games" aria-label="我的对局">
      <h3>
        我的对局
        <button
          type="button"
          className="my-games-all"
          aria-haspopup="dialog"
          onClick={() => setLibrary(true)}
        >
          全部与历史对局 {games.length} ↗
        </button>
      </h3>
      <ul>
        {open.slice(0, LATEST).map((game) => (
          <li key={game.id}>
            <button className="subtle-button" onClick={() => onResume(game.id)}>
              {game.entrepreneur ? (
                <Face game={game} />
              ) : (
                <img
                  alt=""
                  className="album-city"
                  src={assetUrl("/assets/city-model-0.svg")}
                />
              )}
              <b>{game.id}</b>
              <span>{progress(game)}</span>
              <small>{game.seats.map((s) => s.name).join("、")}</small>
              <progress
                aria-label="对局进度"
                max={game.rounds ?? 8}
                value={game.round ?? 0}
              />
              <i aria-hidden="true">{game.ended ? "存档 →" : "继续 →"}</i>
            </button>
          </li>
        ))}
      </ul>
      {!open.length && (
        <p className="my-games-note">
          没有打到一半的对局，{finished} 局已经打完。
        </p>
      )}
      {library && (
        <GameLibrary
          games={games}
          onOpen={onResume}
          onClose={() => setLibrary(false)}
        />
      )}
    </section>
  );
}
