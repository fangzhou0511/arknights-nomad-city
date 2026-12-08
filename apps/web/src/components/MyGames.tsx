import { useEffect, useState } from "react";
import { savedRooms, type RoomView } from "../network.ts";

type Summary = Pick<RoomView, "id" | "phase" | "round" | "seats" | "ended">;

/**
 * Games this browser holds a seat in and that are not finished, read from
 * the saved seat credentials. Every game is saved as it is played, so one
 * click picks it up again without the room code. A game the host ended is
 * listed too: its save slots can bring it back.
 */
export function MyGames({ onResume }: { onResume: (id: string) => void }) {
  const [games, setGames] = useState<Summary[]>([]);
  useEffect(() => {
    let active = true;
    const ids = savedRooms().slice(-12);
    void Promise.all(
      ids.map((id) =>
        fetch(`/api/rooms/${id}`)
          .then((r) => (r.ok ? (r.json() as Promise<Summary>) : null))
          .catch(() => null),
      ),
    ).then((rooms) => {
      if (active)
        setGames(
          rooms
            .filter((r): r is Summary => !!r && r.phase !== "finished")
            .reverse(),
        );
    });
    return () => {
      active = false;
    };
  }, []);
  if (!games.length) return null;
  return (
    <section className="my-games" aria-label="我的对局">
      <h3>我的对局</h3>
      <ul>
        {games.map((game) => (
          <li key={game.id}>
            <button className="subtle-button" onClick={() => onResume(game.id)}>
              <b>{game.id}</b>
              <span>
                {game.phase === "lobby"
                  ? "集结中"
                  : game.ended
                    ? `已结束 · 第 ${game.round ?? 1} 回合`
                    : `第 ${game.round ?? 1} / 8 回合`}
              </span>
              <small>{game.seats.map((s) => s.name).join("、")}</small>
              <i aria-hidden="true">{game.ended ? "存档 →" : "继续 →"}</i>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
