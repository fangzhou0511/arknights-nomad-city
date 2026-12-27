import {
  SEAT_WORDS,
  seatWords,
  type PlayerCount,
} from "../../../../packages/shared/lobby.ts";
import { useId } from "react";
export function RecruitmentOptions({
  album = false,
  isPublic,
  players,
  seats = [2, 3, 4],
  disabled,
  onPublic,
  onPlayers,
}: {
  /** What the chosen scenario leaves open. */
  seats?: readonly number[];
  album?: boolean;
  isPublic: boolean;
  players: PlayerCount;
  disabled: boolean;
  onPublic: (value: boolean) => void;
  onPlayers: (value: PlayerCount) => void;
}) {
  const hint = useId();
  if (album)
    return (
      <div className="album-recruitment">
        {import.meta.env.MODE === "android" ? (
          <strong>本机对局 · 自动安排人机</strong>
        ) : (
          <div role="radiogroup" aria-label="招募方式">
            {[true, false].map((open) => (
              <label key={String(open)}>
                <input
                  type="radio"
                  name="access"
                  aria-label={open ? "公开招募同行者" : "私人邀约"}
                  checked={isPublic === open}
                  disabled={disabled}
                  onChange={() => onPublic(open)}
                />
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                >
                  <path
                    d={
                      open
                        ? "M3 10L19 3v16L3 14zM6 15l2 6h4l-2-5M14 6v11M22 9v5"
                        : "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v4"
                    }
                  />
                </svg>
                {open ? "公开招募" : "私人邀约"}
              </label>
            ))}
          </div>
        )}
        <div role="radiogroup" aria-label="本桌人数">
          <strong>本桌人数</strong>
          {[null, ...seats].map((n) => (
            <label key={n ?? "any"}>
              <input
                type="radio"
                name="capacity"
                checked={n === players}
                disabled={disabled}
                onChange={() => onPlayers(n as PlayerCount)}
              />
              {n ? n + " 人" : "不限"}
            </label>
          ))}
        </div>
      </div>
    );
  return (
    <div className="recruitment-options">
      <label className="recruitment-visibility">
        <input
          type="checkbox"
          aria-label="公开招募同行者"
          aria-describedby={hint}
          checked={isPublic}
          disabled={disabled}
          onChange={(e) => onPublic(e.target.checked)}
        />
        <span>
          <strong>公开招募同行者</strong>
          <small id={hint}>
            {isPublic
              ? "展示在大厅，接受匹配玩家入座"
              : "私人邀约 · 仅通过房间码加入"}
          </small>
        </span>
      </label>
      <label className="recruitment-count">
        本桌人数
        <select
          aria-label="本桌人数"
          value={players ?? ""}
          disabled={disabled}
          onChange={(e) =>
            onPlayers(
              e.target.value ? (Number(e.target.value) as PlayerCount) : null,
            )
          }
        >
          <option value="">不限（{seatWords(seats)} 人）</option>
          {(players && !seats.includes(players)
            ? [...seats, players]
            : seats
          ).map((n) => (
            <option key={n} value={n}>
              {SEAT_WORDS[n - 2]}人局
            </option>
          ))}
        </select>
      </label>
      {isPublic && players === null && (
        <small className="recruitment-note">
          接受任意人数；指定人数的匹配可将本桌确定为二、三或四人局。
        </small>
      )}
    </div>
  );
}
