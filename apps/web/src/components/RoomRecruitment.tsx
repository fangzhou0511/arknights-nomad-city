import { useState } from "react";
import {
  seatWords,
  type PlayerCount,
} from "../../../../packages/shared/lobby.ts";
import { seatsOf } from "../../../../packages/rules/src/scenario.ts";
import type { RoomView } from "../network.ts";
import { RecruitmentOptions } from "./RecruitmentOptions.tsx";
import { Modal } from "./Modal.tsx";
import { useDisplayMode } from "../display-mode.ts";
export function RoomRecruitment({
  room,
  busy,
  onSettings,
  onLeave,
}: {
  room: RoomView;
  busy: boolean;
  onSettings?: (isPublic: boolean, players: PlayerCount) => void;
  onLeave?: () => Promise<void>;
}) {
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  const [settings, setSettings] = useState(false);
  const { phone } = useDisplayMode();
  const options =
    room.me === room.hostId && onSettings ? (
      <RecruitmentOptions
        isPublic={!!room.isPublic}
        players={room.targetPlayers ?? null}
        seats={seatsOf(room.fanCards)}
        disabled={busy || leaving}
        onPublic={(enabled) => onSettings(enabled, room.targetPlayers ?? null)}
        onPlayers={(players) => onSettings(!!room.isPublic, players)}
      />
    ) : null;
  async function leave() {
    if (!onLeave) return;
    setLeaving(true);
    setError("");
    try {
      await onLeave();
    } catch (e) {
      setError(e instanceof Error ? e.message : "离座失败，请重试");
      setLeaving(false);
    }
  }
  return (
    <section className="room-recruitment" aria-label="本桌招募设置">
      <div className="room-recruitment-heading">
        <span>
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <rect x="4" y="10" width="16" height="11" rx="1" />
            <path
              d={
                room.isPublic
                  ? "M7 10V7a5 5 0 0 1 10 0"
                  : "M7 10V7a5 5 0 0 1 10 0v3"
              }
            />
            <path d="M12 14v3" />
          </svg>
          {room.isPublic ? "公开招募" : "私人邀约"}
          {(phone || !options || room.targetPlayers) &&
            (room.targetPlayers
              ? ` · ${room.targetPlayers} 人局`
              : ` · ${seatWords(seatsOf(room.fanCards))} 人`)}
        </span>
        {phone && options && (
          <button className="subtle-button" onClick={() => setSettings(true)}>
            招募设置
          </button>
        )}
        {onLeave && (
          <button
            className="subtle-button"
            disabled={busy || leaving}
            onClick={() => void leave()}
          >
            {leaving ? "正在离座…" : "离开席位"}
          </button>
        )}
      </div>
      {!phone && options}
      {phone && settings && (
        <Modal title="本桌招募设置" onClose={() => setSettings(false)}>
          {options}
        </Modal>
      )}
      {error && (
        <p className="recruit-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
