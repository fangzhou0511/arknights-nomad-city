import { useEffect, useRef, useState } from "react";
import type { RoomView, SaveSummary } from "../network.ts";
import { Modal } from "./Modal.tsx";

const SLOTS = 12;
const time = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * The room's save slots, laid out like a visual novel's save screen: twelve
 * numbered slots, filled ones showing the round, who saved it and the scores
 * at that moment. 保存 fills the next slot, and the new card lights up; 结束
 * ends the game (the host only). The host can load any slot, and the host or
 * whoever saved it can delete it.
 */
export function SaveScreen({
  room,
  disabled,
  phaseName,
  onSave,
  onEnd,
  onLoad,
  onDelete,
  onHome,
  onClose,
}: {
  room: RoomView;
  disabled: boolean;
  phaseName: (phase: string) => string;
  onSave: () => void;
  onEnd: () => void;
  onLoad: (save: SaveSummary) => void;
  onDelete: (save: SaveSummary) => void;
  onHome: () => void;
  onClose: () => void;
}) {
  const saves = room.saves ?? [];
  const host = room.me === room.hostId;
  const seen = useRef(new Set(saves.map((s) => s.id)));
  const [fresh, setFresh] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const added = saves.find((s) => !seen.current.has(s.id));
    for (const s of saves) seen.current.add(s.id);
    if (added) setFresh(added.id);
  }, [saves.map((s) => s.id).join()]);
  const vote = room.vote;
  useEffect(() => {
    if (!vote) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [vote?.id]);
  const names = (ids: string[]) =>
    ids.map((id) => room.seats.find((s) => s.id === id)?.name ?? "").join("、");
  const waiting = vote
    ? vote.voters.filter((id) => !vote.approved.includes(id))
    : [];
  // Oldest first, so slot 01 stays the first save and new ones fill in after.
  const ordered = [...saves].reverse();
  const full = saves.length >= SLOTS;

  return (
    <Modal title="存档" className="save-screen" paged={false} onClose={onClose}>
      <div className="save-screen-body">
        <ol className="save-slots" aria-label="存档位">
          {Array.from({ length: SLOTS }, (_, i) => {
            const save = ordered[i];
            const no = String(i + 1).padStart(2, "0");
            if (!save)
              return (
                <li key={`empty-${i}`} className="save-slot is-empty">
                  <span className="save-no">No.{no}</span>
                  <span className="save-empty">空存档位</span>
                </li>
              );
            const mine = save.bySeat === room.me;
            return (
              <li
                key={save.id}
                className={`save-slot ${fresh === save.id ? "is-new" : ""}`}
                aria-label={`No.${no} 第 ${save.round} 回合 ${phaseName(save.phase)}`}
              >
                <span className="save-no">No.{no}</span>
                <strong className="save-round">
                  第 {save.round} 回合
                  <small>{phaseName(save.phase)}</small>
                </strong>
                <span className="save-meta">
                  {time(save.createdAt)} · {save.by} 保存
                </span>
                <ul className="save-scores">
                  {save.scores.map((s) => (
                    <li key={s.name}>
                      <span>{s.name}</span>
                      <b>{s.score}</b>
                    </li>
                  ))}
                </ul>
                {(host || mine) && (
                  <span className="save-actions">
                    {host && (
                      <button
                        className="secondary-button"
                        disabled={disabled || !!vote}
                        onClick={() => onLoad(save)}
                      >
                        读取
                      </button>
                    )}
                    <button
                      className="subtle-button"
                      disabled={disabled || vote?.saveId === save.id}
                      aria-label={`删除 No.${no} 存档`}
                      onClick={() => onDelete(save)}
                    >
                      删除
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <p className="save-status" role="status">
          {vote
            ? vote.by === room.me
              ? `正在请 ${names(waiting)} 确认${vote.label}…（${Math.max(0, Math.ceil((vote.expires - now) / 1000))} 秒）`
              : `${names([vote.by])} 请求${vote.label}，等待 ${names(waiting)} 确认`
            : room.voteResult && host
              ? room.voteResult.text
              : room.ended
                ? `本局已由 ${room.ended.by} 结束。${host ? "可以读取任一存档继续。" : "房主可以读取存档继续。"}`
                : full
                  ? `存档位已满（${SLOTS} 个），请先删除一个旧存档。`
                  : import.meta.env.MODE === "android"
                    ? "自动续玩会保留最新进度。点击保存可另外保留此刻的棋桌。"
                    : "保存会把当前进度存入下一个空存档位，房内所有玩家都能看到。"}
        </p>
        <footer className="save-footer">
          <button
            className="primary-button"
            disabled={disabled || full || !room.game}
            onClick={onSave}
          >
            保存
          </button>
          {room.ended ? (
            <button className="secondary-button" onClick={onHome}>
              返回首页
            </button>
          ) : (
            <button
              className="danger-button"
              disabled={disabled || !host || !!vote}
              title={host ? undefined : "只有房主可以结束游戏"}
              onClick={onEnd}
            >
              结束游戏
            </button>
          )}
        </footer>
      </div>
    </Modal>
  );
}

/** Before the host ends the game: save first, or end it as it stands. */
export function EndGamePrompt({
  onSave,
  onEnd,
  onClose,
}: {
  onSave: () => void;
  onEnd: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      title="结束游戏"
      className="end-game-prompt"
      paged={false}
      onClose={onClose}
    >
      <div className="seat-claim-body">
        <p>结束前要保存当前进度吗？</p>
        <p className="seat-claim-note">
          {import.meta.env.MODE === "android"
            ? "结束后只能从手动存档继续。选择保存可保留当前进度。"
            : "结束后所有玩家都不能再行动。房主可以读取存档继续。其他在线玩家需要同意结束本局。"}
        </p>
        <div className="seat-claim-actions">
          <button className="subtle-button" onClick={onClose}>
            取消
          </button>
          <button className="secondary-button" onClick={onEnd}>
            否，直接结束
          </button>
          <button className="primary-button" onClick={onSave}>
            是，去存档
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** The host asks the table to end the game or load a save. */
export function TableVotePrompt({
  room,
  onDecide,
}: {
  room: RoomView;
  onDecide: (approve: boolean) => void;
}) {
  const vote = room.vote!;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const host = room.seats.find((s) => s.id === vote.by)?.name ?? "房主";
  return (
    <Modal
      title={vote.kind === "end" ? "房主想结束本局" : "房主想读取存档"}
      className="seat-claim"
      paged={false}
      onClose={() => onDecide(false)}
    >
      <div className="seat-claim-body">
        <p>
          <b>{host}</b> 请求{vote.label}。
        </p>
        <p className="seat-claim-note">
          {vote.kind === "end"
            ? "同意后本局结束，所有玩家都不能再行动；已保存的进度仍可读取。"
            : "同意后棋局回到存档时的状态，之后的进度会被覆盖。"}
          还剩 {Math.max(0, Math.ceil((vote.expires - now) / 1000))}{" "}
          秒，关闭即拒绝。
        </p>
        <div className="seat-claim-actions">
          <button className="secondary-button" onClick={() => onDecide(false)}>
            拒绝
          </button>
          <button className="primary-button" onClick={() => onDecide(true)}>
            同意
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Shown once the game is over early: look at the saves, or go home. */
export function EndedNotice({
  room,
  onSaves,
  onHome,
  onClose,
}: {
  room: RoomView;
  onSaves: () => void;
  onHome: () => void;
  onClose: () => void;
}) {
  const host = room.me === room.hostId;
  return (
    <Modal
      title="本局已结束"
      className="seat-claim"
      paged={false}
      onClose={onClose}
    >
      <div className="seat-claim-body">
        <p>
          <b>{room.ended!.by}</b> 在 {time(room.ended!.at)} 结束了本局。
        </p>
        <p className="seat-claim-note">
          {host
            ? "存档仍然保留，可以在存档界面读取任一存档继续。"
            : "存档仍然保留，房主可以读取存档继续。"}
        </p>
        <div className="seat-claim-actions">
          <button className="secondary-button" onClick={onHome}>
            返回首页
          </button>
          <button className="primary-button" onClick={onSaves}>
            查看存档
          </button>
        </div>
      </div>
    </Modal>
  );
}
