import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import type { Review } from "../network.ts";

/**
 * Reviewing a finished game: which journal entry the table shows, a step to
 * the entries either side, and the way back. While the table is a review,
 * nothing on it can be played.
 */
export function ReviewBar({
  game,
  review,
  onStep,
  onJournal,
  onExit,
}: {
  /** The live, finished game: its journal is what the review walks. */
  game: PlayerView;
  review: Review;
  onStep: (seq: number) => void;
  onJournal: () => void;
  onExit: () => void;
}) {
  const log = game.log;
  const at = log.findIndex((e) => e.seq === review.seq);
  const entry = log[at];
  const actor = game.players.find((p) => p.id === entry?.actor)?.name;
  const previous = log[at - 1];
  const next = log[at + 1];
  return (
    <div
      className={`review-bar ${review.missing ? "is-missing" : ""}`}
      role="region"
      aria-label="复盘"
    >
      <span className="review-badge">复盘 · 只读</span>
      <p className="review-entry" aria-live="polite">
        {entry ? (
          <>
            <b>
              第 {entry.round} 回合 · 第 {at + 1}/{log.length} 条
            </b>
            <span>
              {actor && <strong>{actor}</strong>} {entry.text}
            </span>
          </>
        ) : (
          <b>这条记录不在日志中</b>
        )}
        {review.loading && <em className="review-loading">正在重建…</em>}
      </p>
      <div className="review-controls">
        <button
          className="subtle-button"
          disabled={!previous || review.loading}
          onClick={() => previous && onStep(previous.seq)}
        >
          ‹ 上一条
        </button>
        <button
          className="subtle-button"
          disabled={!next || review.loading}
          onClick={() => next && onStep(next.seq)}
        >
          下一条 ›
        </button>
        <button className="subtle-button" onClick={onJournal}>
          拓荒日志
        </button>
        <button className="primary-button" onClick={onExit}>
          退出复盘
        </button>
      </div>
    </div>
  );
}

/**
 * Over the table when the moment cannot be shown: the table underneath is
 * the present one, so it is covered rather than passed off as history.
 */
export function ReviewMissing({
  review,
  onExit,
}: {
  review: Review;
  onExit: () => void;
}) {
  const waiting = review.loading && !review.view;
  if (!review.missing && !waiting) return null;
  return (
    <div className="review-missing" role={waiting ? "status" : "alert"}>
      <div>
        <h2>
          {waiting ? "正在重建这条记录时的棋桌…" : "无法重建这条记录时的棋桌"}
        </h2>
        {review.missing && <p>{review.missing}</p>}
        {!waiting && (
          <p className="review-missing-note">
            这里不显示现在的棋桌，以免误当作当时的状态。可以换一条记录，或退出复盘。
          </p>
        )}
        {!waiting && (
          <button className="primary-button" onClick={onExit}>
            退出复盘
          </button>
        )}
      </div>
    </div>
  );
}
